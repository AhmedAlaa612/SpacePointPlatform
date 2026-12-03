import { useEffect, useRef } from "react";
import * as THREE from "three";
import { NOSES, clamp, lerp } from "../engine/rocketPhysics";
import type { FlightResult, RocketDerived, RocketDesign } from "../engine/types";
import type { DynCtrl, DynPhase } from "../engine/propulsionAndOrbit";

export interface RocketView3DProps {
  mode: "lab" | "range" | "dynamics" | "r2s";
  design?: RocketDesign;
  derived?: RocketDerived;
  explode?: boolean;
  xray?: boolean;
  showMarkers?: boolean;
  flightResult?: FlightResult | null;
  flightTime?: number;
  dynPhase?: DynPhase;
  dynCtrl?: DynCtrl;
  dynPitch?: number;
  r2sHotFiring?: boolean;
  r2sBurnFrac?: number;
  r2sFaultKind?: string | null;
  className?: string;
}

function disposeTree(o: THREE.Object3D) {
  o.traverse((n) => {
    const mesh = n as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      mats.forEach((m) => {
        if ("map" in m && m.map) (m.map as THREE.Texture).dispose();
        m.dispose();
      });
    }
  });
}

function stdMat(color: number, opts: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.52, metalness: 0.08, ...opts });
}

function buildRocketMesh(D: RocketDesign, g: RocketDerived, xray = false) {
  const root = new THREE.Group();
  const r = g.r;
  const Lps = g.Lps;
  const Lp = g.Lp;
  const Ln = g.Ln;
  const tubeCol = g.vc === "hpr" ? 0xf4f4f5 : g.vc === "model" ? 0xd4d4d8 : 0x52525b;

  if (g.vc === "water") {
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, Math.max(0.05, Lps - 0.04), 32, 1, true),
      stdMat(0x7c3aed, { transparent: true, opacity: xray ? 0.25 : 0.45, side: THREE.DoubleSide, depthWrite: !xray }),
    );
    body.position.y = 0.04 + (Lps - 0.04) / 2;
    root.add(body);
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(r, 0.013, 0.03, 24),
      stdMat(0x27272a),
    );
    neck.position.y = 0.025;
    root.add(neck);
  } else {
    const tube = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, Lps, 36, 1, xray),
      stdMat(tubeCol, { transparent: xray, opacity: xray ? 0.22 : 1, side: THREE.DoubleSide, depthWrite: !xray }),
    );
    tube.position.y = Lps / 2;
    root.add(tube);
    const stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(r * 1.006, r * 1.006, Math.min(0.05, Lps * 0.08), 36),
      stdMat(0x7c3aed),
    );
    stripe.position.y = Lps * 0.85;
    root.add(stripe);
  }

  const bay = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 1.004, r * 1.004, Lp, 36, 1, xray),
    stdMat(0x18181b, { transparent: xray, opacity: xray ? 0.2 : 0.98, side: THREE.DoubleSide }),
  );
  bay.position.y = Lps + Lp / 2;
  root.add(bay);

  if (xray && g.AS.integ) {
    const sled = new THREE.Mesh(new THREE.BoxGeometry(r * 0.9, Lp * 0.65, r * 0.25), stdMat(0x16a34a));
    sled.position.y = Lps + Lp / 2;
    root.add(sled);
  }

  const nosePts: THREE.Vector2[] = [];
  const shape = D.nose.installed ? D.nose.shape : "blunt";
  const Nn = 24;
  const rho = (r * r + Ln * Ln) / (2 * Math.max(1e-4, r));
  for (let i = 0; i <= Nn; i++) {
    const s = i / Nn;
    const xx = s * Ln;
    let rr = r * s;
    if (!D.nose.installed) rr = r;
    else if (shape === "ogive") rr = Math.sqrt(Math.max(0, rho * rho - Math.pow(Ln - xx, 2))) + r - rho;
    else if (shape === "parabolic") rr = r * (2 * s - s * s);
    else if (shape === "vonk") {
      const th = Math.acos(1 - 2 * s);
      rr = (r / Math.sqrt(Math.PI)) * Math.sqrt(Math.max(0, th - Math.sin(2 * th) / 2));
    }
    nosePts.push(new THREE.Vector2(Math.max(0.0005, rr), Ln - xx));
  }
  const nose = new THREE.Mesh(
    new THREE.LatheGeometry(nosePts, 32),
    stdMat(0xf4f4f5, { roughness: 0.35, side: THREE.DoubleSide }),
  );
  nose.position.y = Lps + Lp;
  root.add(nose);

  if (g.finOn && D.fins.n > 0) {
    const F = D.fins;
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.lineTo(0, F.root);
    sh.lineTo(F.span, F.root - F.sweep);
    sh.lineTo(F.span, F.root - F.sweep - F.tip);
    sh.lineTo(0, 0);
    const tk = Math.max(0.002, F.thick / 1000);
    const geo = new THREE.ExtrudeGeometry(sh, { depth: tk, bevelEnabled: false });
    geo.translate(0, 0, -tk / 2);
    for (let i = 0; i < F.n; i++) {
      const h = new THREE.Group();
      h.rotation.y = (i * 2 * Math.PI) / F.n;
      h.position.y = F.offset;
      const fin = new THREE.Mesh(geo, stdMat(i === 0 && Math.abs(F.cant) >= 1 ? 0xe11d48 : 0x7c3aed));
      fin.position.x = r;
      if (i === 0) fin.rotation.x = (F.cant * Math.PI) / 180;
      h.add(fin);
      root.add(h);
    }
  }

  return root;
}

export function RocketView3D({
  mode,
  design,
  derived,
  explode = false,
  xray = false,
  showMarkers = true,
  flightResult,
  flightTime = 0,
  dynPhase = "powered",
  dynCtrl = "passive",
  dynPitch = 0,
  r2sHotFiring = false,
  r2sBurnFrac = 0,
  r2sFaultKind = null,
  className = "",
}: RocketView3DProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef({
    flightResult,
    flightTime,
    dynPhase,
    dynCtrl,
    dynPitch,
    r2sHotFiring,
    r2sBurnFrac,
    r2sFaultKind,
  });

  useEffect(() => {
    stateRef.current = {
      flightResult,
      flightTime,
      dynPhase,
      dynCtrl,
      dynPitch,
      r2sHotFiring,
      r2sBurnFrac,
      r2sFaultKind,
    };
  }, [flightResult, flightTime, dynPhase, dynCtrl, dynPitch, r2sHotFiring, r2sBurnFrac, r2sFaultKind]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x09090b);
    const w0 = Math.max(240, el.clientWidth);
    const h0 = Math.max(200, el.clientHeight);
    const camera = new THREE.PerspectiveCamera(40, w0 / h0, 0.01, 8000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w0, h0, false);
    el.innerHTML = "";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    el.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xf5f3ff, 0x18181b, 0.85));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.0);
    keyLight.position.set(3, 6, 4);
    scene.add(keyLight);

    let orbitAz = 0.65;
    let orbitEl = 0.22;
    let orbitDist = mode === "lab" ? Math.max(1.2, (derived?.L || 0.8) * 1.9) : mode === "dynamics" ? 9.5 : 4.2;
    const orbitTarget = new THREE.Vector3(0, mode === "lab" ? (derived?.L || 0.8) * 0.5 : mode === "dynamics" ? 2.0 : 0.8, 0);

    let dragStart: { x: number; y: number; az: number; el: number } | null = null;
    const onDown = (e: PointerEvent) => {
      dragStart = { x: e.clientX, y: e.clientY, az: orbitAz, el: orbitEl };
    };
    const onMove = (e: PointerEvent) => {
      if (!dragStart) return;
      orbitAz = dragStart.az - (e.clientX - dragStart.x) * 0.008;
      orbitEl = clamp(dragStart.el + (e.clientY - dragStart.y) * 0.006, -0.25, 1.45);
    };
    const onUp = () => {
      dragStart = null;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      orbitDist = clamp(orbitDist * Math.exp(e.deltaY * 0.001), 0.3, 400);
    };

    const dom = renderer.domElement;
    dom.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    dom.addEventListener("wheel", onWheel, { passive: false });

    const ro = new ResizeObserver(() => {
      if (!el) return;
      const w = Math.max(200, el.clientWidth);
      const h = Math.max(180, el.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    ro.observe(el);

    const dynamicGroup = new THREE.Group();
    scene.add(dynamicGroup);

    let plumeMesh: THREE.Mesh | null = null;
    let rocketFlyGroup: THREE.Group | null = null;
    let chuteMesh: THREE.Mesh | null = null;
    let aircraftGroup: THREE.Group | null = null;
    let acElev: THREE.Mesh | null = null;
    let acProp: THREE.Mesh | null = null;
    let dynPlume: THREE.Mesh | null = null;
    let dynChute: THREE.Mesh | null = null;
    let r2sPlume: THREE.Mesh | null = null;

    if (mode === "lab" && design && derived) {
      scene.add(new THREE.GridHelper(6, 24, 0x27272a, 0x18181b));
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(0.015, Math.max(1, derived.L * 1.25), 0.015),
        stdMat(0x71717a, { metalness: 0.7 }),
      );
      rail.position.set(-(derived.r + 0.025), rail.scale.y / 2 + 0.4, 0);
      scene.add(rail);

      const rk = buildRocketMesh(design, derived, xray);
      rk.position.y = 0.05;
      if (explode) {
        rk.children.forEach((child, idx) => {
          child.position.x += (idx % 2 === 0 ? 1 : -1) * 0.04 * (derived.L + 0.4);
          child.position.y += idx * 0.06 * derived.L;
        });
      }
      dynamicGroup.add(rk);

      if (showMarkers) {
        const markerY = (xFromNose: number) => 0.05 + (derived.L - xFromNose);
        const cgMarker = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.014, derived.r * 0.3), 16, 12), stdMat(0xffffff));
        cgMarker.position.set(derived.r + 0.08, markerY(derived.cgDry), 0);
        dynamicGroup.add(cgMarker);

        const cpMarker = new THREE.Mesh(new THREE.SphereGeometry(Math.max(0.014, derived.r * 0.3), 16, 12), stdMat(0xe11d48));
        cpMarker.position.set(derived.r + 0.08, markerY(derived.cp), 0);
        dynamicGroup.add(cpMarker);

        const marginColor = derived.SMmin >= 1 ? 0x16a34a : 0xe11d48;
        const barPts = [
          new THREE.Vector3(-derived.r - 0.08, markerY(derived.cgDry), 0),
          new THREE.Vector3(-derived.r - 0.08, markerY(derived.cp), 0),
        ];
        dynamicGroup.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(barPts),
            new THREE.LineBasicMaterial({ color: marginColor }),
          ),
        );
      }
    } else if (mode === "range" && design && derived) {
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), stdMat(0x18181b, { roughness: 1 }));
      ground.rotation.x = -Math.PI / 2;
      scene.add(ground);
      scene.add(new THREE.GridHelper(600, 30, 0x3f3f46, 0x27272a));

      if (flightResult && flightResult.rec.length > 1) {
        const pts = flightResult.rec.map((r) => new THREE.Vector3(r.x, Math.max(0.05, r.z), -r.y));
        const pathLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: 0x7c3aed }),
        );
        dynamicGroup.add(pathLine);
        const apo = Math.max(20, flightResult.ev.apogee.z);
        orbitDist = clamp(apo * 1.4, 8, 900);
        orbitTarget.set(flightResult.ev.apogee.x * 0.5, apo * 0.4, -flightResult.ev.apogee.y * 0.5);
      }

      rocketFlyGroup = buildRocketMesh(design, derived, false);
      const scaleUp = clamp(orbitDist / 25, 1, 14);
      rocketFlyGroup.scale.setScalar(scaleUp);
      dynamicGroup.add(rocketFlyGroup);

      plumeMesh = new THREE.Mesh(
        new THREE.ConeGeometry(0.18 * scaleUp, 0.9 * scaleUp, 16),
        new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.85 }),
      );
      plumeMesh.rotation.x = Math.PI;
      dynamicGroup.add(plumeMesh);

      chuteMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.45 * scaleUp, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        stdMat(0xe11d48, { side: THREE.DoubleSide }),
      );
      dynamicGroup.add(chuteMesh);
    } else if (mode === "dynamics") {
      scene.add(new THREE.GridHelper(24, 24, 0x27272a, 0x18181b));
      aircraftGroup = new THREE.Group();
      aircraftGroup.position.set(-2.3, 2.2, 0);
      const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.1, 2.5, 20), stdMat(0xe4e4e7));
      fus.rotation.z = Math.PI / 2;
      aircraftGroup.add(fus);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 3.3), stdMat(0x7c3aed));
      wing.position.x = 0.1;
      aircraftGroup.add(wing);
      acElev = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.035, 1.1), stdMat(0xe11d48));
      acElev.position.set(-1.25, 0.04, 0);
      aircraftGroup.add(acElev);
      acProp = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.9, 0.08), stdMat(0x16a34a));
      acProp.position.x = 1.32;
      aircraftGroup.add(acProp);
      scene.add(aircraftGroup);

      rocketFlyGroup = new THREE.Group();
      rocketFlyGroup.position.set(2.4, 1.2, 0);
      const rkBody = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 1.8, 24), stdMat(0xf4f4f5));
      rkBody.position.y = 0.9;
      rocketFlyGroup.add(rkBody);
      const rkNose = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.45, 24), stdMat(0x7c3aed));
      rkNose.position.y = 2.02;
      rocketFlyGroup.add(rkNose);
      dynPlume = new THREE.Mesh(
        new THREE.ConeGeometry(0.14, 1.1, 16),
        new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.85 }),
      );
      dynPlume.rotation.x = Math.PI;
      dynPlume.position.y = -0.55;
      rocketFlyGroup.add(dynPlume);
      dynChute = new THREE.Mesh(
        new THREE.SphereGeometry(0.85, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        stdMat(0xe11d48, { side: THREE.DoubleSide }),
      );
      dynChute.position.y = 2.8;
      rocketFlyGroup.add(dynChute);
      scene.add(rocketFlyGroup);
    } else if (mode === "r2s") {
      scene.add(new THREE.GridHelper(12, 24, 0x27272a, 0x18181b));
      const stand = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.12, 1.6), stdMat(0x27272a));
      stand.position.y = 0.06;
      scene.add(stand);

      const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 1.2, 24), stdMat(0xd4d4d8, { metalness: 0.45 }));
      tank.position.set(-1.3, 0.85, -0.35);
      scene.add(tank);

      const chamber = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.05, 24), stdMat(0x52525b, { metalness: 0.6 }));
      chamber.rotation.z = Math.PI / 2;
      chamber.position.set(0.1, 0.72, 0);
      scene.add(chamber);

      const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.14, 0.24, 24), stdMat(0x18181b, { metalness: 0.7 }));
      nozzle.rotation.z = Math.PI / 2;
      nozzle.position.set(0.75, 0.72, 0);
      scene.add(nozzle);

      r2sPlume = new THREE.Mesh(
        new THREE.ConeGeometry(0.16, 1.8, 20),
        new THREE.MeshBasicMaterial({ color: 0x7c3aed, transparent: true, opacity: 0.9 }),
      );
      r2sPlume.rotation.z = -Math.PI / 2;
      r2sPlume.position.set(1.75, 0.72, 0);
      scene.add(r2sPlume);
    }

    let raf = 0;
    let simT = 0;
    const renderLoop = () => {
      raf = requestAnimationFrame(renderLoop);
      simT += 0.016;
      const st = stateRef.current;

      if (mode === "range" && rocketFlyGroup && st.flightResult?.rec.length) {
        const rec = st.flightResult.rec;
        const tTarget = st.flightTime % Math.max(0.1, st.flightResult.flightTime);
        const s = rec.find((pt) => pt.t >= tTarget) || rec[rec.length - 1];
        rocketFlyGroup.position.set(s.x, Math.max(0.05, s.z), -s.y);
        rocketFlyGroup.rotation.z = -s.th;
        if (plumeMesh) {
          plumeMesh.visible = s.F > 0.5;
          plumeMesh.position.copy(rocketFlyGroup.position).add(new THREE.Vector3(0, -0.35, 0));
        }
        if (chuteMesh) {
          chuteMesh.visible = s.chute;
          chuteMesh.position.copy(rocketFlyGroup.position).add(new THREE.Vector3(0, 1.2, 0));
        }
      }

      if (mode === "dynamics" && aircraftGroup && acElev && acProp && rocketFlyGroup) {
        acProp.rotation.x += 0.35;
        acElev.rotation.z = (st.dynPitch || 0) * 0.35;
        aircraftGroup.rotation.z = (st.dynPitch || 0) * 0.16;
        aircraftGroup.position.y = 2.2 + Math.sin(simT * 1.4) * 0.05;

        const ph = st.dynPhase;
        const y = ph === "powered" ? 0.8 + ((simT * 0.7) % 1.2) : ph === "coast" ? 1.8 : ph === "apogee" ? 2.3 : 1.7;
        rocketFlyGroup.position.y = y;
        rocketFlyGroup.rotation.z = ph === "apogee" ? -0.35 : ph === "descent" ? -1.45 : st.dynCtrl === "tvc" ? Math.sin(simT * 2.5) * 0.08 : 0;
        if (dynPlume) dynPlume.visible = ph === "powered";
        if (dynChute) dynChute.visible = ph === "descent";
      }

      if (mode === "r2s" && r2sPlume) {
        r2sPlume.visible = Boolean(st.r2sHotFiring);
        if (st.r2sHotFiring) {
          const pulse = lerp(0.85, 1.15, Math.random());
          const s = clamp(1 - (st.r2sBurnFrac || 0) * 0.3, 0.4, 1.2) * pulse;
          r2sPlume.scale.set(1, s, 1);
          const mat = r2sPlume.material as THREE.MeshBasicMaterial;
          mat.color.setHex(st.r2sFaultKind === "chug" || st.r2sFaultKind === "burnthrough" ? 0xe11d48 : 0x7c3aed);
        }
      }

      const ce = Math.cos(orbitEl);
      camera.position.set(
        orbitTarget.x + orbitDist * ce * Math.sin(orbitAz),
        orbitTarget.y + orbitDist * Math.sin(orbitEl),
        orbitTarget.z + orbitDist * ce * Math.cos(orbitAz),
      );
      camera.lookAt(orbitTarget);
      renderer.render(scene, camera);
    };
    renderLoop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      dom.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      dom.removeEventListener("wheel", onWheel);
      disposeTree(scene);
      renderer.dispose();
    };
  }, [mode, design, derived, explode, xray, showMarkers, flightResult]);

  // Suppress unused import warning on NOSES cleanly if tree-shaken
  void NOSES;

  return (
    <div
      ref={hostRef}
      className={`w-full h-full min-h-[260px] rounded-[10px] border border-border bg-card overflow-hidden ${className}`}
    />
  );
}
