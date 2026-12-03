/* Drone soccer · online team match (ported from dsmp.js). No React and no DOM in here: a MatchClient talks to the
   claude.ai artifact `room` capability and FlightRun / FlightView3D / the lobby read from it.
   How it works:
   - Everything travels in each player's PRESENCE: team, role, drone summary, and while flying the drone's pose
     about 20 times a second. Each player simulates ONLY their own drone; the others are drawn from their reported
     pose, extrapolated with their velocity, and act as solid 20 cm balls in collisions (each player resolves the
     bump on their own drone, so both sides feel it).
   - One player HOSTS (the earliest to press "Host"): the host's presence carries the match (id, state, clock,
     score). The host tallies goals from each striker's own goal counter. Presence is display data, never authority:
     this is a classroom game, not an anti-cheat system.
   - Without the room (outside claude.ai, signed out) `state` is "none" and the solo soccer missions still work.
   The room is injectable (`new MatchClient({ getRoom })`) so tests can use an in-memory or BroadcastChannel room. */
export const MP_TEAM = { A: { n: "Purple", c: "#a880ff" }, B: { n: "Crimson", c: "#f43f5e" } };
export const MP_DEFAULT = { code: "class1", team: "A", role: "S", nick: "" };
export const mpClean = c => String(c || "").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 24) || "class1";
const rid = () => "m" + Math.random().toString(36).slice(2, 9);
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));

async function defaultGetRoom() {
  return [null, null];
}

export class MatchClient {
  constructor({ settings, onChange, onLive, onToast, getRoom } = {}) {
    this.s = { ...MP_DEFAULT, ...(settings || {}) }; this.onChange = onChange || (() => {}); this.onLive = onLive || (() => {}); this.onToast = onToast || (() => {});
    this.getRoom = getRoom || defaultGetRoom;
    Object.assign(this, { lobby: null, room: null, user: null, myId: null, state: "off", code: "", peers: [], names: {}, host: null, hostData: null, counted: {},
      flightMid: null, remote: new Map(), elSeen: null, elAt: 0, noHostT: 0, err: "", connecting: false, lastPose: 0, lastHostPush: 0, design: null, run: null, timer: 0, unsub: null, dead: false });
  }
  emit() { if (!this.dead) this.onChange(this); }

  /* ---------- connection ---------- */
  async connect() { if (this.connecting || this.lobby || this.dead) return; this.connecting = true; this.emit();
    try { const [room, user] = await this.getRoom(); if (this.dead) return; this.user = user; if (!room) { this.state = "none"; return; }
      this.lobby = room; this.myId = user && user.id ? await user.id().catch(() => null) : null; this.state = "on"; await this.join(this.s.code); }
    catch (e) { this.state = "none"; } finally { this.connecting = false; this.emit(); } }
  async join(code) { code = mpClean(code); this.s.code = code; if (!this.lobby) return this.emit();
    if (this.unsub) { this.unsub(); this.unsub = null; } if (this.room && this.room !== this.lobby) { try { await this.room.leave(); } catch (e) {} }
    this.host = null; this.hostData = null; this.counted = {}; this.peers = []; this.remote.clear(); this.err = "";
    let r; try { r = this.lobby.join ? await this.lobby.join("ds-" + code) : this.lobby; } catch (e) { r = this.lobby; this.err = "Separate match rooms are not available here, so everyone on this page shares one match."; }
    if (this.dead) return; this.room = r; this.code = code;
    this.unsub = r.onPeers(ch => { this.peers = ch.peers; this.onPeers(); }, () => { this.state = "none"; this.emit(); });
    this.presence(); this.startLoop(); this.emit(); }
  async leaveRoom() { if (this.unsub) { this.unsub(); this.unsub = null; }
    if (this.room?.leaveRoom) { try { await this.room.leaveRoom(); } catch (e) {} }
    else if (this.room && this.room !== this.lobby) { try { await this.room.leave(); } catch (e) {} }
    this.room = null; this.code = ""; this.host = null; this.hostData = null; this.counted = {}; this.flightMid = null; this.peers = []; this.remote.clear(); this.err = ""; this.emit(); }
  destroy() { this.dead = true; clearInterval(this.timer); if (this.unsub) this.unsub(); if (this.room && this.room !== this.lobby) this.room.leave().catch(() => {}); else if (this.room) this.room.presence({ v: null, fly: null, host: null }).catch(() => {}); }
  set(patch) { Object.assign(this.s, patch); if (patch.nick != null) this.s.nick = String(patch.nick).slice(0, 24); this.presence(); this.emit(); }
  setDesign(c) { this.design = c ? { m: Math.round(c.mass), l: c.legal ? 1 : 0, tw: +c.tw.toFixed(1) } : null; this.presence(); }

  presence(extra = {}) { if (!this.room) return; const m = this.s, K = this.run && this.run.sk;
    const P = { v: 1, nick: (m.nick || "").slice(0, 24), uid: this.myId, team: m.team, role: m.role, d: this.design, host: this.hostData || null, mid: this.flightMid, g: K && K.mp ? K.goals : 0, ...extra };
    this.room.presence(P).catch(() => {}); }

  /* ---------- who is here ---------- */
  players() { return this.peers.filter(p => p.kind === "viewer" && p.presence && p.presence.v === 1); }
  hostPeer() { const hs = this.players().filter(p => p.presence.host && typeof p.presence.host.since === "number");
    hs.sort((a, b) => a.presence.host.since - b.presence.host.since || (a.peer < b.peer ? -1 : 1)); return hs[0] || null; }
  iAmHost() { const h = this.hostPeer(); return !!(h && h.sameTab); }
  name(p) { const pr = p.by && this.names[p.by]; return (pr && pr.name) || String(p.presence.nick || "").slice(0, 24) || "Player"; }
  async resolveNames() { if (!this.user || !this.user.profiles) return; const ids = [...new Set(this.players().map(p => p.by).filter(x => typeof x === "string"))]; if (!ids.length) return;
    try { const ps = await this.user.profiles(ids); let ch = false; for (const id of ids) if (this.names[id]?.name !== ps[id]?.name) { this.names[id] = ps[id]; ch = true; } if (ch) this.emit(); } catch (e) {} }

  onPeers() { const now = performance.now(), hp = this.hostPeer(); this.host = hp ? hp.presence.host : null;
    if (this.host) { const el = +this.host.el || 0; if (el !== this.elSeen) { this.elSeen = el; this.elAt = now; } this.noHostT = 0; }
    const seen = new Set();   // remote drones
    for (const p of this.players()) { if (p.sameTab) continue; const P = p.presence, F = P.fly; if (!F || !Array.isArray(F.p)) continue; seen.add(p.peer);
      let o = this.remote.get(p.peer); if (!o) { o = { p: [0, 0, 0], v: [0, 0, 0], q: [1, 0, 0, 0] }; this.remote.set(p.peer, o); }
      if (o.raw !== F) { o.raw = F; o.p0 = F.p.slice(0, 3).map(x => (+x || 0) / 1000); o.v = (Array.isArray(F.v) ? F.v : [0, 0, 0]).slice(0, 3).map(x => clampN((+x || 0) / 100, -20, 20)); o.q = Array.isArray(F.q) && F.q.length === 4 ? F.q.map(x => +x || 0) : [1, 0, 0, 0]; o.at = now; }
      o.team = P.team === "B" ? "B" : "A"; o.role = P.role === "S" ? "S" : "D"; o.mass = clampN((P.d && +P.d.m || 100) / 1000, 0.03, 0.3); o.name = this.name(p); o.live = !!(P.mid && this.host && P.mid === this.host.id); }
    for (const k of [...this.remote.keys()]) if (!seen.has(k)) this.remote.delete(k);
    const H = this.host;   // follow the host's match
    if (H && H.st === "live" && H.id !== this.flightMid && !this.run) this.onLive(H);
    if (this.run && this.run.sk?.mp && H && H.id === this.flightMid && H.st === "over" && !this.run.done) this.run.done = `Full time: ${MP_TEAM.A.n} ${H.A} – ${H.B} ${MP_TEAM.B.n}`;
    this.resolveNames(); this.emit(); }

  /* ---------- the loop: host clock and score, my pose, host-left timeout ---------- */
  startLoop() { if (this.timer) return; let last = performance.now(), ui = 0;
    this.timer = setInterval(() => { const now = performance.now(), dt = (now - last) / 1000; last = now; try { this.frame(now, dt); } catch (e) { console.warn(e); } if ((ui += dt) > 0.5) { ui = 0; if (this.host?.st === "live") this.emit(); } }, 50); }
  el() { const H = this.host; if (!H) return null; return (+H.el || 0) + (H.st === "live" ? (performance.now() - this.elAt) / 1000 : 0); }
  frame(now, dt) {
    if (this.hostData && this.iAmHost()) { const D = this.hostData; let ch = false;
      if (D.st === "live") { const el = (Date.now() - D.t0) / 1000 - 3; if (now - this.lastHostPush > 450) { D.el = Math.round(el * 10) / 10; ch = true; this.lastHostPush = now; }
        for (const p of this.players()) { const P = p.presence; if (P.mid !== D.id || P.role !== "S") continue; const g = clampN(+P.g || 0, 0, 99), prev = this.counted[p.peer] || 0;
          if (g > prev) { const tm = P.team === "B" ? "B" : "A"; D[tm] += g - prev; this.counted[p.peer] = g; ch = true; this.onToast(`${MP_TEAM[tm].n} scores! ${D.A} – ${D.B}`); } }
        if (el >= D.dur) { D.st = "over"; D.el = D.dur; ch = true; } }
      if (ch) { this.presence(); this.emit(); } }
    else if (this.hostData && !this.iAmHost() && this.hostPeer()) { this.hostData = null; this.presence(); this.emit(); }   // someone hosted first: step back
    const R = this.run;
    if (R && R.sk?.mp && !R.done) { if (!this.host) { this.noHostT += dt; if (this.noHostT > 10) R.done = "Match ended: the host left"; } }
    if (R && R.sk?.mp && this.room && now - this.lastPose >= 50) { this.lastPose = now; const s = R.sim;
      this.presence({ mid: this.flightMid, fly: { p: s.p.map(x => Math.round(x * 1000)), v: s.v.map(x => Math.round(x * 100)), q: s.q.map(x => Math.round(x * 1000) / 1000), a: R.armed ? 1 : 0 } }); } }
  /* where the other drones are now (extrapolated up to 0.25 s) */
  remotes(now = performance.now()) { const out = []; for (const [k, o] of this.remote) { if (!o.p0) continue; const age = Math.min(0.25, (now - o.at) / 1000);
    o.p = o.p0.map((x, i) => x + o.v[i] * age); o.p[1] = Math.max(0, o.p[1]); out.push({ id: k, ...o }); } return out; }

  /* ---------- host controls ---------- */
  hostMatch() { this.hostData = { since: Date.now(), id: rid(), st: "lobby", el: 0, dur: 180, A: 0, B: 0, t0: 0 }; this.presence(); this.emit(); }
  setDuration(sec) { if (!this.hostData) return; this.hostData.dur = [60, 120, 180].includes(+sec) ? +sec : 180; this.presence(); this.emit(); }
  startMatch() { const D = this.hostData; if (!D) return; Object.assign(D, { id: rid(), st: "live", t0: Date.now(), el: -3, A: 0, B: 0 }); this.counted = {}; this.lastHostPush = 0; this.presence(); this.emit(); }
  endMatch() { if (!this.hostData) return; this.hostData.st = "over"; this.presence(); this.emit(); }
  unhost() { this.hostData = null; this.presence({ host: null }); this.emit(); }

  /* ---------- hooks used by FlightRun, the soccer code and the simulator ---------- */
  me() { return { team: this.s.team, role: this.s.role }; }
  duration() { return (this.host && +this.host.dur) || 180; }
  spawn(me = this.me()) { const sgn = me.team === "B" ? -1 : 1, ps = this.players();
    const mates = ps.filter(p => p.presence.team === me.team && p.presence.role !== "S").map(p => p.peer).sort(); const mine = ps.find(p => p.sameTab);
    const i = Math.max(0, mine ? mates.indexOf(mine.peer) : 0), xs = [-1.2, 1.2, -0.6, 0.6, 0]; return me.role === "S" ? [0, 0, sgn * 2.3] : [xs[i % 5], 0, sgn * 3.4]; }
  canStart() { if (this.state === "none") return "Live matches require joining an active cohort match lobby.";
    if (!this.room) return "Join a match first using your instructor's join code."; if (!this.host || this.host.st !== "live") return "Waiting for your instructor to start the match."; return null; }
  armBlock() { const H = this.host; if (!H) return "No host: the match has no clock."; const el = this.el(); if (H.st === "live" && el < 0) return `Wait: the match starts in ${Math.ceil(-el)} s.`; if (H.st !== "live") return "The match is not live."; return null; }
  attach(run) { this.run = run; if (run) { this.flightMid = this.host && this.host.id; this.noHostT = 0; } this.presence(run ? {} : { fly: null }); }
  hud() { const H = this.host, el = this.el(), left = H ? Math.max(0, (+H.dur || 180) - Math.max(0, el || 0)) : 0;
    return { host: !!H, live: !!H && H.st === "live", A: H ? H.A : 0, B: H ? H.B : 0, starts: el != null && el < 0 ? Math.ceil(-el) : 0, left, team: this.s.team, role: this.s.role }; }
  coach() { const el = this.el(); if (el != null && el < 0) return { h: "Get ready", t: `The match starts in ${Math.ceil(-el)}… then take off (T, or TAKE OFF).` };
    if (!this.host) return { h: "Host left", t: "The host has left: the match will end in a few seconds." }; return null; }
  analyse(run, out) { const H = this.host || { A: 0, B: 0 }, K = run.sk, tm = K.team, my = H[tm] || 0, their = H[tm === "A" ? "B" : "A"] || 0, res = my > their ? "won" : my < their ? "lost" : "draw";
    out.rows = out.rows.filter(r => r[0] !== "Note" && (K.role === "S" || !/^Shots|^Accuracy|^Rim|^Time to first/.test(r[0])));
    out.rows.splice(1, 0, ["Team", MP_TEAM[tm].n], ["Role", K.role === "S" ? "striker" : "defender"], ["Final score", `${MP_TEAM.A.n} ${H.A} – ${H.B} ${MP_TEAM.B.n}`], ["Match result", res], ["Collisions with other drones", String(K.hitsP)]);
    const full = /^Full time/.test(run.done || ""); if (!full) out.rows.push(["Note", "The match did not reach full time for you."]);
    out.pass = full && run.kit.c.legal; out.key = `${MP_TEAM.A.n} ${H.A}–${H.B} ${MP_TEAM.B.n} · ${res}`; out.result = res; return out; }
}

/* A same-browser room for tests and offline demos: every page (tab, iframe) of this origin that calls it shares one
   room through a BroadcastChannel. Not used unless a page asks for it. */
export function localRoom(channel = "db-local-room") { const bc = new BroadcastChannel(channel), me = "p" + Math.random().toString(36).slice(2, 10);
  const all = new Map(), subs = new Set(); let mine = {};
  const list = () => [...all.entries()].map(([peer, presence]) => ({ peer, by: null, isMe: peer === me, sameTab: peer === me, kind: "viewer", guest: false, presence, updatedAt: Date.now() }));
  const fire = () => { const peers = list(); for (const f of subs) f({ peers, joined: [], left: [], updated: [] }); };
  const seen = new Map(); let closed = false; const tm = setInterval(() => { if (closed) return; const t = Date.now(); let ch = false; for (const [k, at] of seen) if (t - at > 3000) { seen.delete(k); all.delete(k); ch = true; } if (ch) fire(); bc.postMessage({ peer: me, presence: mine }); }, 1000);
  bc.onmessage = e => { const { peer, presence, bye } = e.data || {}; if (!peer) return; if (bye) { all.delete(peer); seen.delete(peer); } else { all.set(peer, presence); seen.set(peer, Date.now()); } fire(); };
  const room = { name: channel, presence: async patch => { mine = { ...mine }; for (const [k, v] of Object.entries(patch)) { if (v === null) delete mine[k]; else mine[k] = v; } all.set(me, mine); bc.postMessage({ peer: me, presence: mine }); fire(); },
    peers: () => list(), onPeers: f => { subs.add(f); queueMicrotask(() => f({ peers: list(), joined: list(), left: [], updated: [] })); return () => subs.delete(f); },
    connected: () => true, join: async name => localRoom(channel + ":" + name), leave: async () => { if (closed) return; closed = true; clearInterval(tm); bc.postMessage({ peer: me, bye: 1 }); bc.close(); } };
  return room; }
