import {
  createDroneMatchWs,
  getDroneMatchByCodeApi,
  joinDroneMatchApi,
  leaveDroneMatchApi,
  listCohortDroneMatchesApi,
  scoreDroneMatchGoalApi,
  type DroneMatchOut,
  type DroneMatchRole,
  type DroneMatchSide,
} from "@/api/droneMatches";

interface RoomSubscriber {
  (evt: { peers: unknown[]; joined: unknown[]; left: unknown[]; updated: unknown[] }): void;
}

export function createSpacePointMatchRoom({
  userId,
  cohortId,
  defaultCallsign,
}: {
  userId: string;
  cohortId?: string | null;
  defaultCallsign?: string;
}) {
  return async function getRoom(): Promise<[unknown, { id: () => Promise<string> }]> {
    let activeMatch: DroneMatchOut | null = null;
    let ws: WebSocket | null = null;
    const subs = new Set<RoomSubscriber>();
    const errSubs = new Set<() => void>();
    const poseMap = new Map<string, { fly?: unknown; d?: unknown; team?: string; role?: string; nick?: string }>();
    const selfState: { team: DroneMatchSide; role: DroneMatchRole; nick: string; d: unknown; goals: number } = {
      team: "A",
      role: "S",
      nick: defaultCallsign || "Pilot",
      d: null,
      goals: 0,
    };

    const buildPeers = () => {
      if (!activeMatch) return [];
      const startedMs = activeMatch.started_at ? Date.parse(activeMatch.started_at) : 0;
      const el =
        activeMatch.status === "live" && startedMs
          ? (Date.now() - startedMs) / 1000 - 3
          : activeMatch.status === "over"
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
            nick: "Ops",
            spectator: true,
            host: {
              since: 1,
              id: activeMatch.id,
              st: activeMatch.status,
              dur: activeMatch.duration_s,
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

    const emitPeers = () => {
      const peers = buildPeers();
      for (const cb of subs) cb({ peers, joined: [], left: [], updated: [] });
    };

    const openWs = (matchId: string) => {
      if (ws) {
        ws.close();
        ws = null;
      }
      const sock = createDroneMatchWs(matchId);
      if (!sock) return;
      ws = sock;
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
            emitPeers();
          } else if (msg.type === "pose" || msg.type === "presence") {
            const uid = String(msg.payload.user_id || "");
            if (uid && uid !== userId) {
              poseMap.set(uid, {
                fly: msg.payload.fly,
                d: msg.payload.d,
                team: typeof msg.payload.team === "string" ? msg.payload.team : undefined,
                role: typeof msg.payload.role === "string" ? msg.payload.role : undefined,
                nick: typeof msg.payload.callsign === "string" ? msg.payload.callsign : undefined,
              });
              emitPeers();
            }
          }
        } catch {
          // Ignore malformed WS packets
        }
      };
    };

    const connectToCode = async (roomName: string) => {
      const cleanCode = roomName.replace(/^ds-/i, "").trim().toUpperCase();
      let found: DroneMatchOut | null = null;
      if (cleanCode && cleanCode !== "CLASS1") {
        found = await getDroneMatchByCodeApi(cleanCode);
      } else if (cohortId) {
        const list = await listCohortDroneMatchesApi(cohortId);
        found = list.find((m) => m.status !== "over") || null;
      }
      if (!found) {
        activeMatch = null;
        emitPeers();
        return room;
      }
      const joined = await joinDroneMatchApi(found.id, {
        side: selfState.team,
        role: selfState.role,
        callsign: selfState.nick,
      });
      activeMatch = joined;
      poseMap.clear();
      openWs(joined.id);
      emitPeers();
      return room;
    };

    const room = {
      name: "spacepoint-cohort",
      join: async (name: string) => connectToCode(name),
      leave: async () => {
        if (ws) {
          ws.close();
          ws = null;
        }
      },
      leaveRoom: async () => {
        const matchId = activeMatch && activeMatch.status !== "over" ? activeMatch.id : null;
        activeMatch = null;
        poseMap.clear();
        if (ws) {
          ws.close();
          ws = null;
        }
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
        const nextTeam = (patch.team === "B" ? "B" : patch.team === "A" ? "A" : selfState.team) as DroneMatchSide;
        const nextRole = (patch.role === "D" ? "D" : patch.role === "S" ? "S" : selfState.role) as DroneMatchRole;
        const nextNick = typeof patch.nick === "string" && patch.nick.trim() ? patch.nick.trim() : selfState.nick;
        const changedRoster =
          nextTeam !== selfState.team || nextRole !== selfState.role || nextNick !== selfState.nick;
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

        if (changedRoster && activeMatch && activeMatch.status !== "over") {
          void joinDroneMatchApi(activeMatch.id, {
            side: selfState.team,
            role: selfState.role,
            callsign: selfState.nick,
          })
            .then((updated) => {
              activeMatch = updated;
              emitPeers();
            })
            .catch(() => {});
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
