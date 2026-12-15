import {
  createDroneMatchApi,
  createDroneMatchWs,
  endDroneMatchApi,
  getDroneMatchByCodeApi,
  joinDroneMatchApi,
  leaveDroneMatchApi,
  resolveDroneMatchApi,
  scoreDroneMatchGoalApi,
  startDroneMatchApi,
  type DroneMatchHandling,
  type DroneMatchOut,
  type DroneMatchRole,
  type DroneMatchSide,
} from "@/api/droneMatches";

interface RoomSubscriber {
  (evt: { peers: unknown[]; joined: unknown[]; left: unknown[]; updated: unknown[]; poseOnly?: boolean }): void;
}

const POSE_STALE_MS = 4000;
const WS_BASE_DELAY_MS = 1000;
const WS_MAX_DELAY_MS = 30000;

export function createSpacePointMatchRoom({
  userId,
  cohortId,
  cohorts,
  defaultCallsign,
  onMatchChange,
}: {
  userId: string;
  cohortId?: string | null;
  cohorts?: Array<{ id: string; name: string; program_title?: string }>;
  defaultCallsign?: string;
  onMatchChange?: (match: DroneMatchOut | null) => void;
}) {
  return async function getRoom(): Promise<[unknown, { id: () => Promise<string> }]> {
    let activeMatch: DroneMatchOut | null = null;
    let currentCohortId: string | null | undefined = cohortId;
    let currentCohorts = cohorts || [];
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempt = 0;
    let wsClosedByUs = false;
    const subs = new Set<RoomSubscriber>();
    const errSubs = new Set<() => void>();
    const poseMap = new Map<
      string,
      { fly?: unknown; d?: unknown; team?: string; role?: string; nick?: string; updatedAt: number }
    >();
    const selfState: { team: DroneMatchSide; role: DroneMatchRole; nick: string; d: unknown; goals: number } = {
      team: "A",
      role: "S",
      nick: defaultCallsign || "Pilot",
      d: null,
      goals: 0,
    };

    const pruneStalePoses = () => {
      const now = Date.now();
      for (const [uid, entry] of poseMap) {
        if (now - entry.updatedAt > POSE_STALE_MS) {
          poseMap.delete(uid);
        }
      }
    };

    const buildPeers = () => {
      if (!activeMatch) return [];
      pruneStalePoses();
      const startedMs = activeMatch.started_at ? Date.parse(activeMatch.started_at) : 0;
      const el =
        activeMatch.status === "live" && startedMs
          ? (Date.now() - startedMs) / 1000 - 3
          : activeMatch.status === "over" || activeMatch.status === "cancelled"
            ? activeMatch.duration_s
            : 0;
      const peers: unknown[] = [
        {
          peer: "__host__",
          by: null,
          sameTab: false,
          kind: "viewer",
          presence: {
            v: 1,
            nick: "Match Host",
            spectator: true,
            host: {
              since: 1,
              id: activeMatch.id,
              code: activeMatch.join_code,
              title: activeMatch.title,
              st: activeMatch.status,
              dur: activeMatch.duration_s,
              maxPerSide: activeMatch.max_per_side,
              handling: activeMatch.handling || "easy",
              sensitivity: activeMatch.sensitivity ?? 1,
              canManage: activeMatch.can_manage,
              departedSides: activeMatch.departed_sides || [],
              createdBy: activeMatch.created_by,
              A: activeMatch.score_a,
              B: activeMatch.score_b,
              t0: startedMs,
              el,
            },
          },
        },
      ];
      for (const p of activeMatch.players) {
        const pose = poseMap.get(p.user_id);
        peers.push({
          peer: p.user_id,
          by: p.user_id,
          sameTab: p.user_id === userId,
          kind: "viewer",
          presence: {
            v: 1,
            nick: pose?.nick || p.callsign,
            uid: p.user_id,
            team: pose?.team || p.side,
            role: pose?.role || p.role,
            mid: activeMatch.id,
            d: pose?.d ?? (p.user_id === userId ? selfState.d : null),
            fly: pose?.fly ?? null,
          },
        });
      }
      return peers;
    };

    const emitPeers = (poseOnly = false) => {
      const peers = buildPeers();
      for (const cb of subs) cb({ peers, joined: [], left: [], updated: [], poseOnly });
    };

    const closeWs = () => {
      wsClosedByUs = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (ws) {
        ws.close();
        ws = null;
      }
    };

    const openWs = (matchId: string, isReconnect = false) => {
      closeWs();
      wsClosedByUs = false;
      const sock = createDroneMatchWs(matchId);
      if (!sock) return;
      ws = sock;

      sock.onopen = () => {
        reconnectAttempt = 0;
        if (isReconnect && activeMatch) {
          void getDroneMatchByCodeApi(activeMatch.join_code)
            .then((latest) => {
              if (activeMatch && activeMatch.id === latest.id) {
                activeMatch = latest;
                onMatchChange?.(latest);
                emitPeers();
              }
            })
            .catch(() => {});
        }
      };

      sock.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; payload?: Record<string, unknown> };
          if (!msg.payload) return;
          if (
            msg.type === "roster_update" ||
            msg.type === "match_started" ||
            msg.type === "score_update" ||
            msg.type === "match_ended"
          ) {
            activeMatch = msg.payload as unknown as DroneMatchOut;
            onMatchChange?.(activeMatch);
            emitPeers();
          } else if (msg.type === "peer_left") {
            const uid = String(msg.payload.user_id || "");
            if (uid) {
              poseMap.delete(uid);
              emitPeers();
            }
          } else if (msg.type === "pose" || msg.type === "presence") {
            const uid = String(msg.payload.user_id || "");
            if (uid && uid !== userId) {
              poseMap.set(uid, {
                fly: msg.payload.fly,
                d: msg.payload.d,
                team: typeof msg.payload.team === "string" ? msg.payload.team : undefined,
                role: typeof msg.payload.role === "string" ? msg.payload.role : undefined,
                nick: typeof msg.payload.callsign === "string" ? msg.payload.callsign : undefined,
                updatedAt: Date.now(),
              });
              emitPeers(true);
            }
          }
        } catch {
          // Ignore malformed WS packets
        }
      };

      sock.onclose = () => {
        if (
          wsClosedByUs ||
          !activeMatch ||
          activeMatch.id !== matchId ||
          activeMatch.status === "over" ||
          activeMatch.status === "cancelled"
        ) {
          return;
        }
        const delay = Math.min(WS_BASE_DELAY_MS * 2 ** reconnectAttempt, WS_MAX_DELAY_MS);
        reconnectAttempt += 1;
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          if (!wsClosedByUs && activeMatch && activeMatch.id === matchId) {
            openWs(matchId, true);
          }
        }, delay);
      };
    };

    const pickJoinSlot = (match: DroneMatchOut): { side: DroneMatchSide; role: DroneMatchRole } => {
      const existing = match.players.find((p) => p.user_id === userId);
      if (existing) {
        return { side: existing.side, role: existing.role };
      }
      const maxPer = match.max_per_side || 3;
      const sideA = match.players.filter((p) => p.side === "A");
      const sideB = match.players.filter((p) => p.side === "B");
      let side: DroneMatchSide = selfState.team;
      if (side === "A" && sideA.length >= maxPer && sideB.length < maxPer) side = "B";
      else if (side === "B" && sideB.length >= maxPer && sideA.length < maxPer) side = "A";
      else if (side === "A" && sideB.length < sideA.length) side = "B";

      const sidePlayers = side === "A" ? sideA : sideB;
      const hasStriker = sidePlayers.some((p) => p.role === "S");
      const role: DroneMatchRole = hasStriker ? "D" : "S";
      return { side, role };
    };

    const syncSelfFromMatch = (match: DroneMatchOut) => {
      const me = match.players.find((p) => p.user_id === userId);
      if (me) {
        selfState.team = me.side;
        selfState.role = me.role;
      }
    };

    const connectToCode = async (roomName: string) => {
      const cleanCode = roomName.replace(/^ds-/i, "").trim().toUpperCase();
      if (!cleanCode) {
        throw new Error("Enter a match join code.");
      }
      const found = await getDroneMatchByCodeApi(cleanCode);
      const slot = pickJoinSlot(found);
      const joined = await joinDroneMatchApi(found.id, {
        side: slot.side,
        role: slot.role,
        callsign: selfState.nick,
      });
      activeMatch = joined;
      selfState.goals = 0;
      syncSelfFromMatch(joined);
      poseMap.clear();
      openWs(joined.id);
      onMatchChange?.(joined);
      emitPeers();
      return room;
    };

    const createPickupMatch = async (opts?: {
      cohortId?: string;
      durationS?: number;
      maxPerSide?: number;
      title?: string;
      handling?: DroneMatchHandling;
      sensitivity?: number;
    }) => {
      const resolvedCohortId = opts?.cohortId || currentCohortId || currentCohorts?.[0]?.id;
      if (!resolvedCohortId) {
        throw new Error("Enroll in or select a cohort before creating a match.");
      }
      const created = await createDroneMatchApi({
        cohort_id: resolvedCohortId,
        mode: "individual_pickup",
        duration_s: opts?.durationS ?? 120,
        max_per_side: opts?.maxPerSide ?? 1,
        title: opts?.title?.trim() || undefined,
        handling: opts?.handling ?? "easy",
        sensitivity: opts?.sensitivity ?? 1,
      });
      const joined = await joinDroneMatchApi(created.id, {
        side: "A",
        role: "S",
        callsign: selfState.nick,
      });
      activeMatch = joined;
      selfState.goals = 0;
      syncSelfFromMatch(joined);
      poseMap.clear();
      openWs(joined.id);
      onMatchChange?.(joined);
      emitPeers();
      return joined;
    };

    const room = {
      name: "spacepoint-cohort",
      cohorts: currentCohorts,
      setCohorts: (
        nextCohorts: Array<{ id: string; name: string; program_title?: string }>,
        nextCohortId?: string | null,
      ) => {
        currentCohorts = nextCohorts || [];
        room.cohorts = currentCohorts;
        if (nextCohortId !== undefined) {
          currentCohortId = nextCohortId;
        }
      },
      code: () => activeMatch?.join_code || "",
      selfSide: () => selfState.team,
      selfRole: () => selfState.role,
      join: async (name: string) => connectToCode(name),
      createMatch: createPickupMatch,
      startMatch: async () => {
        if (!activeMatch) throw new Error("Join a match first.");
        const updated = await startDroneMatchApi(activeMatch.id);
        activeMatch = updated;
        selfState.goals = 0;
        onMatchChange?.(updated);
        emitPeers();
        return updated;
      },
      endMatch: async () => {
        if (!activeMatch) throw new Error("Join a match first.");
        const updated = await endDroneMatchApi(activeMatch.id);
        activeMatch = updated;
        onMatchChange?.(updated);
        emitPeers();
        return updated;
      },
      resolveMatch: async (action: "claim_win" | "cancel") => {
        if (!activeMatch) throw new Error("Join a match first.");
        const updated = await resolveDroneMatchApi(activeMatch.id, action);
        activeMatch = updated;
        onMatchChange?.(updated);
        emitPeers();
        return updated;
      },
      leave: async () => {
        closeWs();
      },
      leaveRoom: async () => {
        const matchId =
          activeMatch && activeMatch.status !== "over" && activeMatch.status !== "cancelled"
            ? activeMatch.id
            : null;
        activeMatch = null;
        poseMap.clear();
        closeWs();
        onMatchChange?.(null);
        emitPeers();
        if (matchId) {
          await leaveDroneMatchApi(matchId).catch(() => {});
        }
      },
      peers: () => buildPeers(),
      onPeers: (cb: RoomSubscriber, onErr?: () => void) => {
        subs.add(cb);
        if (onErr) errSubs.add(onErr);
        queueMicrotask(() => cb({ peers: buildPeers(), joined: buildPeers(), left: [], updated: [] }));
        return () => {
          subs.delete(cb);
          if (onErr) errSubs.delete(onErr);
        };
      },
      presence: async (patch: Record<string, unknown>) => {
        const prevTeam = selfState.team;
        const prevRole = selfState.role;
        const prevNick = selfState.nick;
        const nextTeam = (patch.team === "B" ? "B" : patch.team === "A" ? "A" : selfState.team) as DroneMatchSide;
        const nextRole = (patch.role === "D" ? "D" : patch.role === "S" ? "S" : selfState.role) as DroneMatchRole;
        const nextNick = typeof patch.nick === "string" && patch.nick.trim() ? patch.nick.trim() : selfState.nick;
        const changedRoster = nextTeam !== prevTeam || nextRole !== prevRole || nextNick !== prevNick;
        selfState.team = nextTeam;
        selfState.role = nextRole;
        selfState.nick = nextNick;
        if (patch.d !== undefined) selfState.d = patch.d;

        const g = typeof patch.g === "number" ? patch.g : selfState.goals;
        if (g > selfState.goals && activeMatch && activeMatch.status === "live") {
          const diff = g - selfState.goals;
          selfState.goals = g;
          for (let i = 0; i < diff; i += 1) {
            void scoreDroneMatchGoalApi(activeMatch.id, selfState.team).catch(() => {});
          }
        } else if (patch.g === 0) {
          selfState.goals = 0;
        }

        if (changedRoster && activeMatch && activeMatch.status !== "over" && activeMatch.status !== "cancelled") {
          void joinDroneMatchApi(activeMatch.id, {
            side: selfState.team,
            role: selfState.role,
            callsign: selfState.nick,
          })
            .then((updated) => {
              activeMatch = updated;
              onMatchChange?.(updated);
              emitPeers();
            })
            .catch(() => {
              // Revert local selection if backend rejected (e.g. side is full)
              selfState.team = prevTeam;
              selfState.role = prevRole;
              selfState.nick = prevNick;
              emitPeers();
            });
        }

        if (ws && ws.readyState === WebSocket.OPEN && (patch.fly !== undefined || patch.d !== undefined)) {
          ws.send(
            JSON.stringify({
              type: "pose",
              payload: {
                fly: patch.fly ?? null,
                d: selfState.d,
                team: selfState.team,
                role: selfState.role,
                callsign: selfState.nick,
              },
            }),
          );
        }
      },
    };

    return [room, { id: async () => userId }];
  };
}
