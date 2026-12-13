/* Drone soccer online team match client. No React or DOM in here:
   MatchClient talks to the SpacePoint room adapter and FlightRun / FlightView3D / MatchLobby read from it. */
export const MP_TEAM = { A: { n: "Red", c: "#E11D48" }, B: { n: "Blue", c: "#2563EB" } };
export const MP_DEFAULT = { code: "", team: "A", role: "S", nick: "" };
export const mpClean = (c) => String(c || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 24);
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

async function defaultGetRoom() {
  return [null, null];
}

export class MatchClient {
  constructor({ settings, onChange, onLive, onToast, getRoom } = {}) {
    this.s = { ...MP_DEFAULT, ...(settings || {}) };
    this.onChange = onChange || (() => {});
    this.onLive = onLive || (() => {});
    this.onToast = onToast || (() => {});
    this.getRoom = getRoom || defaultGetRoom;
    Object.assign(this, {
      lobby: null,
      room: null,
      user: null,
      myId: null,
      state: "off",
      code: "",
      peers: [],
      names: {},
      host: null,
      hostData: null,
      counted: {},
      flightMid: null,
      remote: new Map(),
      elSeen: null,
      elAt: 0,
      noHostT: 0,
      err: "",
      connecting: false,
      autoEndSent: false,
      lastPose: 0,
      lastHostPush: 0,
      design: null,
      run: null,
      timer: 0,
      unsub: null,
      dead: false,
      cohortsOverride: null,
      cohortIdOverride: "",
    });
  }

  setRoomContext({ getRoom, cohorts, cohortId } = {}) {
    if (getRoom) this.getRoom = getRoom;
    let changed = false;
    if (Array.isArray(cohorts)) {
      this.cohortsOverride = cohorts;
      changed = true;
    }
    if (typeof cohortId === "string") {
      this.cohortIdOverride = cohortId;
      changed = true;
    }
    if (this.lobby?.setCohorts) {
      this.lobby.setCohorts(this.cohortsOverride || [], this.cohortIdOverride || "");
    }
    if (changed) this.emit();
  }

  emit() {
    if (!this.dead) this.onChange(this);
  }

  /* ---------- connection ---------- */
  async connect() {
    if (this.connecting || this.lobby || this.dead) return;
    this.connecting = true;
    this.emit();
    try {
      const [room, user] = await this.getRoom();
      if (this.dead) return;
      this.user = user;
      if (!room) {
        this.state = "none";
        return;
      }
      this.lobby = room;
      this.myId = user && user.id ? await user.id().catch(() => null) : null;
      this.state = "on";
      const initialCode = mpClean(this.s.code);
      if (initialCode) {
        await this.join(initialCode);
      }
    } catch {
      this.state = "none";
    } finally {
      this.connecting = false;
      this.emit();
    }
  }

  async join(code) {
    const clean = mpClean(code);
    this.s.code = clean;
    if (!this.lobby) {
      this.emit();
      return;
    }
    if (!clean) {
      this.err = "Enter a match join code.";
      this.emit();
      return;
    }
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.room && this.room !== this.lobby && this.room.leave) {
      try {
        await this.room.leave();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.host = null;
    this.hostData = null;
    this.counted = {};
    this.autoEndSent = false;
    this.peers = [];
    this.remote.clear();
    this.err = "";
    let r;
    try {
      r = this.lobby.join ? await this.lobby.join(clean) : this.lobby;
    } catch (e) {
      const detail = e?.response?.data?.detail;
      this.err = typeof detail === "string" ? detail : e?.message || "Could not join match.";
      this.room = null;
      this.code = "";
      this.emit();
      return;
    }
    if (this.dead) return;
    this.room = r;
    const syncedCode = r.code ? mpClean(r.code()) : clean;
    this.code = syncedCode || clean;
    this.s.code = this.code;
    if (r.selfSide) this.s.team = r.selfSide();
    if (r.selfRole) this.s.role = r.selfRole();
    this.unsub = r.onPeers(
      (ch) => {
        this.peers = ch.peers;
        this.onPeers(!!ch.poseOnly);
      },
      () => {
        this.state = "none";
        this.emit();
      },
    );
    if (r.peers) {
      this.peers = r.peers();
      if (this.peers.length) this.onPeers(false);
    }
    this.presence();
    this.startLoop();
    this.emit();
  }

  async createMatch(opts = {}) {
    if (!this.lobby?.createMatch) {
      this.err = "Match creation is unavailable in offline mode.";
      this.emit();
      return null;
    }
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    this.err = "";
    this.autoEndSent = false;
    this.peers = [];
    this.remote.clear();
    try {
      const match = await this.lobby.createMatch(opts);
      if (this.dead) return null;
      this.room = this.lobby;
      this.code = mpClean(match.join_code);
      this.s.code = this.code;
      this.s.team = this.lobby.selfSide ? this.lobby.selfSide() : "A";
      this.s.role = this.lobby.selfRole ? this.lobby.selfRole() : "S";
      this.unsub = this.room.onPeers(
        (ch) => {
          this.peers = ch.peers;
          this.onPeers(!!ch.poseOnly);
        },
        () => {
          this.state = "none";
          this.emit();
        },
      );
      this.presence();
      this.startLoop();
      this.emit();
      return match;
    } catch (e) {
      const detail = e?.response?.data?.detail;
      this.err = typeof detail === "string" ? detail : e?.message || "Could not create match.";
      this.emit();
      return null;
    }
  }

  async leaveRoom() {
    if (this.unsub) {
      this.unsub();
      this.unsub = null;
    }
    if (this.room?.leaveRoom) {
      try {
        await this.room.leaveRoom();
      } catch {
        // Ignore cleanup errors
      }
    } else if (this.room && this.room !== this.lobby && this.room.leave) {
      try {
        await this.room.leave();
      } catch {
        // Ignore cleanup errors
      }
    }
    this.room = null;
    this.code = "";
    this.host = null;
    this.hostData = null;
    this.counted = {};
    this.autoEndSent = false;
    this.flightMid = null;
    this.peers = [];
    this.remote.clear();
    this.err = "";
    this.emit();
  }

  destroy() {
    this.dead = true;
    clearInterval(this.timer);
    if (this.unsub) this.unsub();
    if (this.room && this.room !== this.lobby && this.room.leave) {
      this.room.leave().catch(() => {});
    } else if (this.room) {
      this.room.presence({ v: null, fly: null, host: null }).catch(() => {});
    }
  }

  set(patch) {
    Object.assign(this.s, patch);
    if (patch.nick != null) this.s.nick = String(patch.nick).slice(0, 24);
    this.presence();
    this.emit();
  }

  setDesign(c) {
    this.design = c ? { m: Math.round(c.mass), l: c.legal ? 1 : 0, tw: +c.tw.toFixed(1) } : null;
    this.presence();
  }

  presence(extra = {}) {
    if (!this.room) return;
    const m = this.s;
    const K = this.run && this.run.sk;
    const P = {
      v: 1,
      nick: (m.nick || "").slice(0, 24),
      uid: this.myId,
      team: m.team,
      role: m.role,
      d: this.design,
      host: this.hostData || null,
      mid: this.flightMid,
      g: K && K.mp ? K.goals : 0,
      ...extra,
    };
    this.room.presence(P).catch(() => {});
  }

  /* ---------- who is here ---------- */
  players() {
    return this.peers.filter((p) => p.kind === "viewer" && p.presence && p.presence.v === 1);
  }

  hostPeer() {
    const hs = this.players().filter((p) => p.presence.host && typeof p.presence.host.since === "number");
    hs.sort((a, b) => a.presence.host.since - b.presence.host.since || (a.peer < b.peer ? -1 : 1));
    return hs[0] || null;
  }

  iAmHost() {
    const h = this.hostPeer();
    return !!(h && h.sameTab);
  }

  maxPerSide() {
    return Number(this.host?.maxPerSide) || 3;
  }

  canManage() {
    return !!(this.host?.canManage || this.iAmHost());
  }

  availableCohorts() {
    if (Array.isArray(this.cohortsOverride) && this.cohortsOverride.length > 0) {
      return this.cohortsOverride;
    }
    return this.lobby?.cohorts || [];
  }

  preferredCohortId() {
    return this.cohortIdOverride || this.availableCohorts()?.[0]?.id || "";
  }

  name(p) {
    const pr = p.by && this.names[p.by];
    return (pr && pr.name) || String(p.presence.nick || "").slice(0, 24) || "Player";
  }

  async resolveNames() {
    if (!this.user || !this.user.profiles) return;
    const ids = [...new Set(this.players().map((p) => p.by).filter((x) => typeof x === "string"))];
    if (!ids.length) return;
    try {
      const ps = await this.user.profiles(ids);
      let ch = false;
      for (const id of ids) {
        if (this.names[id]?.name !== ps[id]?.name) {
          this.names[id] = ps[id];
          ch = true;
        }
      }
      if (ch) this.emit();
    } catch {
      // Ignore profile resolution failures
    }
  }

  onPeers(poseOnly = false) {
    const now = performance.now();
    const hp = this.hostPeer();
    const nextHost = hp ? hp.presence.host : null;
    if (!poseOnly) {
      this.host = nextHost;
      if (this.host) {
        const el = +this.host.el || 0;
        if (el !== this.elSeen) {
          this.elSeen = el;
          this.elAt = now;
        }
        this.noHostT = 0;
        if (this.host.st !== "over" && this.host.st !== "cancelled") {
          this.autoEndSent = false;
        }
      }
    }
    const seen = new Set();
    for (const p of this.players()) {
      if (p.sameTab) continue;
      const P = p.presence;
      const F = P.fly;
      if (!F || !Array.isArray(F.p)) continue;
      seen.add(p.peer);
      let o = this.remote.get(p.peer);
      if (!o) {
        o = { p: [0, 0, 0], v: [0, 0, 0], q: [1, 0, 0, 0] };
        this.remote.set(p.peer, o);
      }
      if (o.raw !== F) {
        o.raw = F;
        o.p0 = F.p.slice(0, 3).map((x) => (+x || 0) / 1000);
        o.v = (Array.isArray(F.v) ? F.v : [0, 0, 0]).slice(0, 3).map((x) => clampN((+x || 0) / 100, -20, 20));
        o.q = Array.isArray(F.q) && F.q.length === 4 ? F.q.map((x) => +x || 0) : [1, 0, 0, 0];
        o.at = now;
      }
      o.team = P.team === "B" ? "B" : "A";
      o.role = P.role === "S" ? "S" : "D";
      o.mass = clampN(((P.d && +P.d.m) || 100) / 1000, 0.03, 0.3);
      o.name = this.name(p);
      const activeH = this.host || nextHost;
      o.live = !!(P.mid && activeH && P.mid === activeH.id);
    }
    for (const k of [...this.remote.keys()]) {
      if (!seen.has(k)) this.remote.delete(k);
    }
    if (poseOnly) return;

    const H = this.host;
    if (H && H.st === "live" && H.id !== this.flightMid && !this.run) this.onLive(H);
    if (this.run && this.run.sk?.mp && H && H.id === this.flightMid && (H.st === "over" || H.st === "cancelled") && !this.run.done) {
      this.run.done = H.st === "cancelled" ? "Match cancelled" : `Full time: ${MP_TEAM.A.n} ${H.A} – ${H.B} ${MP_TEAM.B.n}`;
    }
    this.resolveNames();
    this.emit();
  }

  /* ---------- the loop: clock, pose, host-left timeout ---------- */
  startLoop() {
    if (this.timer) return;
    let last = performance.now();
    let ui = 0;
    this.timer = setInterval(() => {
      const now = performance.now();
      const dt = (now - last) / 1000;
      last = now;
      try {
        this.frame(now, dt);
      } catch (e) {
        console.warn(e);
      }
      if ((ui += dt) > 0.5) {
        ui = 0;
        if (this.host?.st === "live") this.emit();
      }
    }, 50);
  }

  el() {
    const H = this.host;
    if (!H) return null;
    return (+H.el || 0) + (H.st === "live" ? (performance.now() - this.elAt) / 1000 : 0);
  }

  frame(now, dt) {
    const H = this.host;
    if (H && H.st === "live" && this.room?.endMatch && !this.autoEndSent) {
      const el = this.el();
      if (el != null && el >= (+H.dur || 180)) {
        this.autoEndSent = true;
        this.room.endMatch().catch(() => {
          this.autoEndSent = false;
        });
      }
    }
    const R = this.run;
    if (R && R.sk?.mp && !R.done) {
      if (!this.host) {
        this.noHostT += dt;
        if (this.noHostT > 10) R.done = "Match ended: the room disconnected";
      }
    }
    if (R && R.sk?.mp && this.room && now - this.lastPose >= 50) {
      this.lastPose = now;
      const s = R.sim;
      this.presence({
        mid: this.flightMid,
        fly: {
          p: s.p.map((x) => Math.round(x * 1000)),
          v: s.v.map((x) => Math.round(x * 100)),
          q: s.q.map((x) => Math.round(x * 1000) / 1000),
          a: R.armed ? 1 : 0,
        },
      });
    }
  }

  /* where the other drones are now (extrapolated up to 0.25 s) */
  remotes(now = performance.now()) {
    const out = [];
    for (const [k, o] of this.remote) {
      if (!o.p0) continue;
      const age = Math.min(0.25, (now - o.at) / 1000);
      o.p = o.p0.map((x, i) => x + o.v[i] * age);
      o.p[1] = Math.max(0, o.p[1]);
      out.push({ id: k, ...o });
    }
    return out;
  }

  /* ---------- match lifecycle ---------- */
  async startMatch() {
    if (this.room?.startMatch) {
      try {
        await this.room.startMatch();
        this.err = "";
      } catch (e) {
        const detail = e?.response?.data?.detail;
        this.err = typeof detail === "string" ? detail : e?.message || "Could not start match.";
        this.emit();
      }
    }
  }

  async endMatch() {
    if (this.room?.endMatch) {
      try {
        await this.room.endMatch();
        this.err = "";
      } catch (e) {
        const detail = e?.response?.data?.detail;
        this.err = typeof detail === "string" ? detail : e?.message || "Could not end match.";
        this.emit();
      }
    }
  }

  async resolveMatch(action) {
    if (this.room?.resolveMatch) {
      try {
        await this.room.resolveMatch(action);
        this.err = "";
      } catch (e) {
        const detail = e?.response?.data?.detail;
        this.err = typeof detail === "string" ? detail : e?.message || "Could not resolve match.";
        this.emit();
      }
    }
  }

  /* ---------- hooks used by FlightRun, the soccer code and the simulator ---------- */
  me() {
    return { team: this.s.team, role: this.s.role };
  }

  duration() {
    return (this.host && +this.host.dur) || 180;
  }

  spawn(me = this.me()) {
    const sgn = me.team === "B" ? -1 : 1;
    const ps = this.players();
    const mates = ps.filter((p) => p.presence.team === me.team && p.presence.role !== "S").map((p) => p.peer).sort();
    const mine = ps.find((p) => p.sameTab);
    const i = Math.max(0, mine ? mates.indexOf(mine.peer) : 0);
    const xs = [-1.2, 1.2, -0.6, 0.6, 0];
    return me.role === "S" ? [0, 0, sgn * 2.3] : [xs[i % 5], 0, sgn * 3.4];
  }

  canStart() {
    if (this.state === "none") return "Sign in to join a live cohort match.";
    if (!this.room) return "Create a pickup match or enter a join code first.";
    if (!this.host || this.host.st !== "live") return "Waiting for the match creator or instructor to start the match.";
    return null;
  }

  armBlock() {
    const H = this.host;
    if (!H) return "No host: the match has no clock.";
    const el = this.el();
    if (H.st === "live" && el < 0) return `Wait: the match starts in ${Math.ceil(-el)} s.`;
    if (H.st !== "live") return "The match is not live.";
    return null;
  }

  attach(run) {
    this.run = run;
    if (run) {
      this.flightMid = this.host && this.host.id;
      this.noHostT = 0;
    }
    this.presence(run ? {} : { fly: null });
  }

  hud() {
    const H = this.host;
    const el = this.el();
    const left = H ? Math.max(0, (+H.dur || 180) - Math.max(0, el || 0)) : 0;
    return {
      host: !!H,
      live: !!H && H.st === "live",
      A: H ? H.A : 0,
      B: H ? H.B : 0,
      starts: el != null && el < 0 ? Math.ceil(-el) : 0,
      left,
      team: this.s.team,
      role: this.s.role,
    };
  }

  coach() {
    const el = this.el();
    if (el != null && el < 0) return { h: "Get ready", t: `The match starts in ${Math.ceil(-el)}… then take off (T, or TAKE OFF).` };
    if (!this.host) return { h: "Disconnected", t: "Match room connection was lost." };
    return null;
  }

  analyse(run, out) {
    const H = this.host || { A: 0, B: 0 };
    if (H.st === "cancelled") {
      out.rows = out.rows.filter((r) => r[0] !== "Note" && !/^Shots|^Accuracy|^Rim|^Time to first/.test(r[0]));
      out.rows.splice(1, 0, ["Match result", "cancelled"]);
      out.pass = false;
      out.key = "Match cancelled";
      out.result = "cancelled";
      out.scoreA = H.A || 0;
      out.scoreB = H.B || 0;
      out.serverEnded = true;
      return out;
    }
    const K = run.sk;
    const tm = K.team;
    const my = H[tm] || 0;
    const their = H[tm === "A" ? "B" : "A"] || 0;
    const res = my > their ? "won" : my < their ? "lost" : "draw";
    out.rows = out.rows.filter((r) => r[0] !== "Note" && (K.role === "S" || !/^Shots|^Accuracy|^Rim|^Time to first/.test(r[0])));
    out.rows.splice(
      1,
      0,
      ["Team", MP_TEAM[tm].n],
      ["Role", K.role === "S" ? "striker" : "defender"],
      ["Final score", `${MP_TEAM.A.n} ${H.A} – ${H.B} ${MP_TEAM.B.n}`],
      ["Match result", res],
      ["Collisions with other drones", String(K.hitsP)],
    );
    const full = /^Full time/.test(run.done || "");
    if (!full) out.rows.push(["Note", "The match did not reach full time for you."]);
    out.pass = full && run.kit.c.legal;
    out.key = `${MP_TEAM.A.n} ${H.A}–${H.B} ${MP_TEAM.B.n} — ${res}`;
    out.result = res;
    out.scoreA = H.A || 0;
    out.scoreB = H.B || 0;
    out.serverEnded = H.st === "over";
    return out;
  }
}
