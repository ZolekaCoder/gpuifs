import { useEffect, useMemo, useRef, useState, type Dispatch } from 'react';
import * as THREE from 'three';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Instances, Instance, Html, ContactShadows } from '@react-three/drei';
import { EffectComposer, N8AO } from '@react-three/postprocessing';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import {
  SITE_B_BAYS, RACK_STATE_LABEL, RACK_STATE_STEP, fmtDayShort, autoBays, rackStatesAtPoint, previewMove, fmtUSD, cloneTerms,
  type RackStatus, type RackState, type Terms,
} from '../engine';
import { currentRevision, type Action, type UIState } from './store';
import type { Display } from './display';
import { doorAlpha, doorColor, serverFace, floorTile, pduFace, grille, bayDecal } from './textures';
import { Icon } from './Shell';

/* Metres. 42U enclosure, 600 × 1200 mm footprint (EIA-310 rails). */
const RW = 0.6, RH = 2.0, RD = 1.2;
const HALL_W = 7.0, HALL_D = 5.2;
const HALL_X = { A: -4.6, B: 4.6 } as const;
const bayLocalX = (i: number) => -2.1 + i * RW;
const bayWorld = (bay: string): [number, number, number] => [HALL_X[bay[0] as 'A' | 'B'] + bayLocalX(Number(bay.slice(1)) - 1), 0, 0];
const TRAY_Y = 2.55;
const CAM: [number, number, number] = [-2.2, 7.8, 13.6];
const TARGET: [number, number, number] = [0, 0.7, -0.3];
const LED: Record<RackState, string> = { installed: '#1c1f22', in_transit: '#1c1f22', powered: '#d39a35', commissioned: '#47b06a', accepted: '#47b06a' };

RectAreaLightUniformsLib.init();

type P = { state: UIState; dispatch: Dispatch<Action>; d: Display; onCommit: (t: Terms, label: string) => void };

export function Scene3D(p: P) {
  const { state, dispatch, d } = p;
  const sch = d.res('schedule');
  const racks = useMemo(() => rackStatesAtPoint(sch, state.clock), [sch, state.clock]);
  return (
    <section className="scene" aria-label="Equipment view: Site A and Site B halls">
      <Canvas shadows dpr={[1, 2]} camera={{ position: CAM, fov: 30, near: 0.1, far: 120 }}
        gl={{ antialias: false, preserveDrawingBuffer: true, toneMapping: THREE.AgXToneMapping, toneMappingExposure: 1.15 }}>
        <Stage {...p} racks={racks} />
      </Canvas>
      <div className="ov tl"><span className="hall3d" style={{ fontSize: 13 }}>Equipment<span>Same scale · illustrative layout · state at {fmtDayShort(state.clock.day)}</span></span></div>
      <div className="ov tr">
        <button className="gbtn" onClick={() => dispatch({ type: 'RESET_CAMERA' })} title="Return to the default three-quarter view"><Icon name="cam" /> Default view</button>
      </div>
      <div className="ov bl" aria-label="Rack state key">
        {(['installed', 'powered', 'commissioned', 'accepted'] as RackState[]).map((s) => (
          <span key={s} style={{ display: 'inline-flex', gap: 5, alignItems: 'center', color: '#c9d0d6' }}>
            <span className="pips">{[1, 2, 3, 4].map((i) => <i key={i} className={RACK_STATE_STEP[s] >= i ? 'on' : ''} />)}</span>{RACK_STATE_LABEL[s]}
          </span>
        ))}
      </div>
    </section>
  );
}

function Env() {
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const env = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.32;
    return () => { env.dispose(); pm.dispose(); };
  }, [gl, scene]);
  return null;
}

function CameraRig({ tick }: { tick: number }) {
  const controls = useThree((s) => s.controls) as any;
  const camera = useThree((s) => s.camera);
  useEffect(() => {
    if (!controls) return;
    camera.position.set(...CAM);
    controls.target.set(...TARGET);
    controls.update();
  }, [tick, controls, camera]);
  return null;
}

function Stage({ state, dispatch, d, onCommit, racks }: P & { racks: RackStatus[] }) {
  const terms = currentRevision(state).terms;
  const [drag, setDrag] = useState<{ ids: string[]; point: THREE.Vector3 } | null>(null);
  const [hoverBay, setHoverBay] = useState<string | null>(null);
  const controls = useThree((s) => s.controls) as any;
  useEffect(() => { if (controls) controls.enabled = !drag; }, [drag, controls]);

  const prev = useRef(new Map<string, string>());
  const [flash, setFlash] = useState<Set<string>>(new Set());
  useEffect(() => {
    const changed = new Set<string>();
    for (const r of racks) {
      const k = `${r.site}${r.bay}${r.state}`;
      if (prev.current.has(r.rackId) && prev.current.get(r.rackId) !== k) changed.add(r.rackId);
      prev.current.set(r.rackId, k);
    }
    if (changed.size) {
      setFlash(changed);
      const id = setTimeout(() => setFlash(new Set()), 1600);
      return () => clearTimeout(id);
    }
  }, [racks]);

  const visible = racks.filter((r) => r.state !== 'in_transit');
  const occB = new Set(visible.filter((r) => r.site === 'B').map((r) => r.bay));
  const occA = new Set(visible.filter((r) => r.site === 'A').map((r) => r.bay));
  const sch = d.res('schedule');

  const startDrag = (e: ThreeEvent<PointerEvent>, r: RackStatus) => {
    if (!r.movable || r.site !== 'A') return;
    e.stopPropagation();
    const ids = state.selectedRacks.includes(r.rackId) ? state.selectedRacks : [r.rackId];
    if (!state.selectedRacks.includes(r.rackId)) dispatch({ type: 'SET_RACKS', ids });
    setDrag({ ids, point: e.point.clone() });
  };
  const restBays = (bay: string, ids: string[]) => {
    const others = terms.placements.filter((p) => !ids.includes(p.rackId) && p.bay !== bay);
    return { others, rest: autoBays({ ...terms, placements: [...others, { rackId: ids[0], bay }] }, ids.slice(1)) };
  };
  const drop = (bay: string | null) => {
    if (drag && bay) {
      const { others, rest } = restBays(bay, drag.ids);
      const next = { ...cloneTerms(terms), placements: [...others, { rackId: drag.ids[0], bay }, ...drag.ids.slice(1).map((id, i) => ({ rackId: id, bay: rest[i] }))].filter((p) => p.bay) };
      onCommit(next, `Move ${drag.ids.join(', ')} → Site B`);
    }
    setDrag(null);
    setHoverBay(null);
  };
  const preview = drag && hoverBay ? previewMove({ ...terms, placements: terms.placements.filter((p) => !drag.ids.includes(p.rackId)) }, drag.ids, [hoverBay, ...restBays(hoverBay, drag.ids).rest]) : null;

  return (
    <>
      <color attach="background" args={['#0f1113']} />
      <fog attach="fog" args={['#0f1113', 22, 40]} />
      <Env />
      <CameraRig tick={state.cameraResetTick} />
      <hemisphereLight args={['#dfe6ec', '#1a1d20', 0.18]} />
      <directionalLight position={[-6, 12, 9]} intensity={0.55} color="#f3f1ec" castShadow shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-11} shadow-camera-right={11} shadow-camera-top={6} shadow-camera-bottom={-6} shadow-bias={-0.0004} shadow-normalBias={0.02} />
      <OrbitControls makeDefault target={TARGET} minDistance={5} maxDistance={26} maxPolarAngle={Math.PI * 0.47} enableDamping dampingFactor={0.12} />

      <Hall site="A" energised={false} />
      <Hall site="B" energised />

      {SITE_B_BAYS.filter((b) => b.available).map((b) => (
        <BayPad key={b.id} id={b.id} free={!occB.has(b.id)} hover={hoverBay === b.id} onEnter={() => drag && setHoverBay(b.id)} onLeave={() => setHoverBay(null)} onUp={() => drop(b.id)} />
      ))}
      {racks.filter((r) => r.movable && !occA.has(r.rackId)).map((r) => <BayPad key={`A-${r.rackId}`} id={r.rackId} free={false} hover={false} />)}

      <Racks racks={visible} tenants={SITE_B_BAYS.filter((b) => !b.available).map((b) => b.id)} selected={state.selectedRacks} flash={flash}
        onClick={(id) => dispatch({ type: 'TOGGLE_RACK', id })} onDown={startDrag} />

      {racks.filter((r) => r.proposedBay || r.state === 'in_transit').map((r) => {
        const bay = r.proposedBay ?? sch.terms.placements.find((p) => p.rackId === r.rackId)?.bay;
        return bay ? <Ghost key={r.rackId} pos={bayWorld(bay)} /> : null;
      })}
      {drag && <Ghost pos={[drag.point.x, 0, drag.point.z]} strong />}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.002, 0]} visible={false} onPointerMove={(e) => drag && setDrag({ ...drag, point: e.point.clone() })} onPointerUp={() => drop(hoverBay)}>
        <planeGeometry args={[30, 14]} />
        <meshBasicMaterial />
      </mesh>
      {preview && hoverBay && (
        <Html position={[bayWorld(hoverBay)[0], 0.1, 1.0]} zIndexRange={[30, 0]}>
          <div className="tag3d proposed">
            Bay {hoverBay} · {preview.capacityAfter} free after · {preview.quote.required ? 'supplier quote required' : fmtUSD(preview.quote.amount!)} · commissioning {fmtDayShort(preview.earliestCommissioningDay)}
          </div>
        </Html>
      )}

      <Labels state={state} d={d} racks={racks} flash={flash} />
      <Html position={[HALL_X.A - 3.3, 3.25, -HALL_D / 2]} zIndexRange={[10, 0]}><div className="hall3d">Site A · Hall A1<span>Utility power delayed to 01 Feb</span></div></Html>
      <Html position={[HALL_X.B - 3.3, 3.25, -HALL_D / 2]} zIndexRange={[10, 0]}><div className="hall3d">Site B · Hall B2<span>Four compatible bays</span></div></Html>

      <ContactShadows position={[0, 0.006, 0]} scale={[22, 8]} opacity={0.5} blur={2.4} far={2.2} resolution={1024} frames={1} key={racks.map((r) => r.site + r.bay).join()} />
      <EffectComposer multisampling={4} enableNormalPass={false}>
        <N8AO aoRadius={0.55} intensity={2.4} distanceFalloff={0.9} halfRes quality="medium" />
      </EffectComposer>
    </>
  );
}

function Hall({ site, energised }: { site: 'A' | 'B'; energised: boolean }) {
  const x0 = HALL_X[site];
  const floor = useMemo(() => { const t = floorTile(false); t.repeat.set(HALL_W / 0.6, HALL_D / 0.6); return t; }, []);
  const perf = useMemo(() => { const t = floorTile(true); t.repeat.set(4.8 / 0.6, 2); return t; }, []);
  const pdu = useMemo(() => pduFace(energised), [energised]);
  const gr = useMemo(() => grille(), []);
  const outer = site === 'A' ? -HALL_W / 2 : HALL_W / 2;
  const wallX = outer + (site === 'A' ? 0.08 : -0.08);
  const rungs = useMemo(() => Array.from({ length: 19 }, (_, i) => -2.7 + i * 0.3), []);
  return (
    <group position={[x0, 0, 0]}>
      <mesh position={[0, -0.22, 0]} receiveShadow><boxGeometry args={[HALL_W, 0.44, HALL_D]} /><meshStandardMaterial color="#3a3f45" roughness={0.9} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.001, 0]} receiveShadow><planeGeometry args={[HALL_W, HALL_D]} /><meshStandardMaterial map={floor} roughness={0.62} metalness={0.05} /></mesh>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.003, 1.2]} receiveShadow><planeGeometry args={[4.8, 1.2]} /><meshStandardMaterial map={perf} roughness={0.55} metalness={0.3} /></mesh>
      {[0.62, 1.82, -0.62, -1.75].map((z) => (
        <mesh key={z} rotation-x={-Math.PI / 2} position={[0, 0.004, z]}><planeGeometry args={[5.6, 0.04]} /><meshStandardMaterial color="#b8962e" roughness={0.5} /></mesh>
      ))}
      <mesh position={[0, 1.5, -HALL_D / 2 + 0.08]} receiveShadow castShadow><boxGeometry args={[HALL_W, 3.0, 0.16]} /><meshStandardMaterial color="#383d43" roughness={0.88} /></mesh>
      <mesh position={[wallX, 1.5, 0]} receiveShadow castShadow><boxGeometry args={[0.16, 3.0, HALL_D]} /><meshStandardMaterial color="#383d43" roughness={0.88} /></mesh>
      <mesh position={[0, 3.006, -HALL_D / 2 + 0.08]}><boxGeometry args={[HALL_W, 0.012, 0.16]} /><meshStandardMaterial color="#8a9198" /></mesh>
      <mesh position={[wallX, 3.006, 0]}><boxGeometry args={[0.16, 0.012, HALL_D]} /><meshStandardMaterial color="#8a9198" /></mesh>
      <mesh position={[site === 'A' ? -2.95 : 2.95, 1.0, -HALL_D / 2 + 0.6]} castShadow receiveShadow><boxGeometry args={[0.9, 2.0, 0.85]} /><meshStandardMaterial color="#c3c7cb" roughness={0.5} metalness={0.2} /></mesh>
      <mesh position={[site === 'A' ? -2.95 : 2.95, 1.05, -HALL_D / 2 + 1.026]}><planeGeometry args={[0.76, 1.6]} /><meshStandardMaterial map={gr} roughness={0.6} metalness={0.25} /></mesh>
      {[1.2, -1.2].map((z) => (
        <group key={z} position={[0, 2.95, z]}>
          <mesh><boxGeometry args={[4.6, 0.04, 0.12]} /><meshStandardMaterial color="#d9dde1" emissive="#f4f6f8" emissiveIntensity={1.6} toneMapped={false} /></mesh>
          <rectAreaLight width={4.6} height={0.2} intensity={5.5} color="#f2f5f8" position={[0, -0.03, 0]} rotation={[-Math.PI / 2, 0, 0]} />
        </group>
      ))}
      <group position={[0, TRAY_Y, -0.15]}>
        {[-0.23, 0.23].map((z) => <mesh key={z} position={[0, 0, z]} castShadow><boxGeometry args={[5.6, 0.08, 0.018]} /><meshStandardMaterial color="#b8bdc3" metalness={0.9} roughness={0.32} /></mesh>)}
        <Instances limit={24} castShadow>
          <boxGeometry args={[0.022, 0.014, 0.46]} />
          <meshStandardMaterial color="#b8bdc3" metalness={0.9} roughness={0.32} />
          {rungs.map((x) => <Instance key={x} position={[x, -0.035, 0]} />)}
        </Instances>
        <mesh position={[0, -0.004, -0.06]} castShadow><boxGeometry args={[5.5, 0.05, 0.18]} /><meshStandardMaterial color="#1d2a38" roughness={0.6} /></mesh>
        <mesh position={[0, -0.004, 0.11]} castShadow><boxGeometry args={[5.5, 0.04, 0.12]} /><meshStandardMaterial color="#c9a73a" roughness={0.5} /></mesh>
        <Instances limit={10}>
          <cylinderGeometry args={[0.007, 0.007, 0.45, 6]} />
          <meshStandardMaterial color="#8d939a" metalness={0.85} roughness={0.35} />
          {[-2.6, -0.9, 0.9, 2.6].flatMap((x) => [-0.23, 0.23].map((z) => <Instance key={`${x}${z}`} position={[x, 0.24, z]} />))}
        </Instances>
      </group>
      <mesh position={[0, 2.3, -0.52]} castShadow><boxGeometry args={[5.6, 0.12, 0.1]} /><meshStandardMaterial color="#d4d8dc" metalness={0.55} roughness={0.38} /></mesh>
      <Instances limit={8} castShadow>
        <boxGeometry args={[0.16, 0.13, 0.12]} />
        <meshStandardMaterial color="#c4c8cd" metalness={0.45} roughness={0.45} />
        {Array.from({ length: 8 }, (_, i) => <Instance key={i} position={[bayLocalX(i), 2.17, -0.52]} />)}
      </Instances>
      <Instances limit={8}>
        <boxGeometry args={[0.025, 0.025, 0.004]} />
        <meshBasicMaterial color={energised ? '#47b06a' : '#2a2e33'} toneMapped={false} />
        {Array.from({ length: 8 }, (_, i) => <Instance key={i} position={[bayLocalX(i) + 0.04, 2.17, -0.458]} />)}
      </Instances>
      <mesh position={[2.85, RH / 2, 0]} castShadow receiveShadow><boxGeometry args={[0.7, RH, RD]} /><meshStandardMaterial color="#c3c7cc" metalness={0.35} roughness={0.48} /></mesh>
      <mesh position={[2.85, 1.05, RD / 2 + 0.002]}><planeGeometry args={[0.56, 1.5]} /><meshStandardMaterial map={pdu} roughness={0.5} metalness={0.25} /></mesh>
      <Html position={[2.85, 2.25, 0.62]} center zIndexRange={[10, 0]}><div className="tag3d" style={{ transform: 'translate(-50%,-50%)' }}>PDU-{site}1 <span className="m">{energised ? 'energised' : 'de-energised'}</span></div></Html>
    </group>
  );
}

interface R3 { id: string; x: number; z: number; state: RackState; tenant: boolean }

function Racks({ racks, tenants, selected, flash, onClick, onDown }: {
  racks: RackStatus[]; tenants: string[]; selected: string[]; flash: Set<string>;
  onClick: (id: string) => void; onDown: (e: ThreeEvent<PointerEvent>, r: RackStatus) => void;
}) {
  const alpha = useMemo(() => doorAlpha(), []);
  const dcol = useMemo(() => doorColor(), []);
  const face = useMemo(() => serverFace(), []);
  const list: R3[] = [
    ...racks.map((r) => { const [x, , z] = bayWorld(r.bay); return { id: r.rackId, x, z, state: r.state, tenant: false }; }),
    ...tenants.map((b) => { const [x, , z] = bayWorld(b); return { id: b, x, z, state: 'accepted' as RackState, tenant: true }; }),
  ];
  const byId = new Map(racks.map((r) => [r.rackId, r]));
  const nodeYs = Array.from({ length: 8 }, (_, n) => 0.085 + 0.0445 + (n * 4 + 2) * 0.0445);
  const [hover, setHover] = useState<string | null>(null);
  useEffect(() => { document.body.style.cursor = hover ? 'pointer' : 'auto'; return () => { document.body.style.cursor = 'auto'; }; }, [hover]);
  const cableKey = list.map((r) => r.id + r.x).join();
  const cables = useMemo(() => list.map((r) => {
    const mk = (dx: number, color: string, rad: number, dz: number) => {
      const c = new THREE.CatmullRomCurve3([new THREE.Vector3(r.x + dx, RH, -0.3), new THREE.Vector3(r.x + dx, RH + 0.22, -0.28), new THREE.Vector3(r.x + dx * 0.6, TRAY_Y - 0.02, dz)]);
      return { geo: new THREE.TubeGeometry(c, 12, rad, 6, false), color };
    };
    const p = new THREE.CatmullRomCurve3([new THREE.Vector3(r.x + 0.04, 2.1, -0.52), new THREE.Vector3(r.x + 0.06, 2.06, -0.5), new THREE.Vector3(r.x + 0.08, RH + 0.005, -0.48)]);
    return { id: r.id, parts: [mk(-0.12, '#1d2a38', 0.03, -0.21), mk(0.1, '#c9a73a', 0.018, -0.04), { geo: new THREE.TubeGeometry(p, 8, 0.012, 6, false), color: '#3a3f45' }] };
  }), [cableKey]);

  return (
    <>
      <Instances limit={16} castShadow receiveShadow>
        <boxGeometry args={[RW - 0.01, RH, RD]} />
        <meshStandardMaterial color="#ffffff" metalness={0.55} roughness={0.5} />
        {list.map((r) => (
          <Instance key={r.id} position={[r.x, RH / 2, r.z]} color={r.tenant ? '#2b3036' : hover === r.id ? '#26384d' : '#1b1e22'}
            onClick={r.tenant ? undefined : (e: ThreeEvent<MouseEvent>) => { e.stopPropagation(); onClick(r.id); }}
            onPointerDown={r.tenant ? undefined : (e: ThreeEvent<PointerEvent>) => onDown(e, byId.get(r.id)!)}
            onPointerOver={r.tenant ? undefined : (e: ThreeEvent<PointerEvent>) => { e.stopPropagation(); setHover(r.id); }}
            onPointerOut={r.tenant ? undefined : () => setHover(null)} />
        ))}
      </Instances>
      <Instances limit={16}>
        <planeGeometry args={[RW - 0.06, RH - 0.06]} />
        <meshStandardMaterial map={face} roughness={0.6} metalness={0.3} />
        {list.map((r) => <Instance key={r.id} position={[r.x, RH / 2, r.z + RD / 2 - 0.035]} />)}
      </Instances>
      <Instances limit={16 * 8}>
        <boxGeometry args={[0.018, 0.012, 0.004]} />
        <meshBasicMaterial toneMapped={false} />
        {list.flatMap((r) => nodeYs.map((y, i) => <Instance key={`${r.id}${i}`} position={[r.x - 0.2, y, r.z + RD / 2 - 0.031]} color={LED[r.state]} />))}
      </Instances>
      <Instances limit={16}>
        <planeGeometry args={[RW - 0.03, RH - 0.03]} />
        <meshStandardMaterial map={dcol} alphaMap={alpha} alphaTest={0.5} metalness={0.7} roughness={0.36} side={THREE.DoubleSide} />
        {list.map((r) => <Instance key={r.id} position={[r.x, RH / 2, r.z + RD / 2 + 0.004]} />)}
      </Instances>
      <Instances limit={16}>
        <boxGeometry args={[0.018, 0.2, 0.03]} />
        <meshStandardMaterial color="#aeb4ba" metalness={0.9} roughness={0.25} />
        {list.map((r) => <Instance key={r.id} position={[r.x + 0.25, 1.05, r.z + RD / 2 + 0.02]} />)}
      </Instances>
      <Instances limit={16}>
        <planeGeometry args={[0.16, 0.035]} />
        <meshStandardMaterial color="#e3e6e8" roughness={0.6} />
        {list.map((r) => <Instance key={r.id} position={[r.x, RH - 0.06, r.z + RD / 2 + 0.008]} />)}
      </Instances>
      <Instances limit={64}>
        <cylinderGeometry args={[0.025, 0.03, 0.05, 10]} />
        <meshStandardMaterial color="#2c3035" metalness={0.6} roughness={0.5} />
        {list.flatMap((r) => [[-0.25, -0.55], [0.25, -0.55], [-0.25, 0.55], [0.25, 0.55]].map(([dx, dz], i) => <Instance key={`${r.id}f${i}`} position={[r.x + dx, 0.025, r.z + dz]} />))}
      </Instances>
      <Instances limit={64}>
        <boxGeometry args={[0.075, 0.012, 0.055]} />
        <meshStandardMaterial color="#ffffff" roughness={0.55} />
        {list.filter((r) => !r.tenant).flatMap((r) => [0, 1, 2, 3].map((i) => (
          <Instance key={`${r.id}p${i}`} position={[r.x - 0.165 + i * 0.11, RH + 0.007, r.z + RD / 2 - 0.06]} color={RACK_STATE_STEP[r.state] > i ? '#f1f3f5' : '#30353b'} />
        )))}
      </Instances>
      {cables.map((c) => c.parts.map((p, i) => (
        <mesh key={`${c.id}${i}`} geometry={p.geo} castShadow><meshStandardMaterial color={p.color} roughness={0.55} metalness={0.1} /></mesh>
      )))}
      {list.filter((r) => selected.includes(r.id) || flash.has(r.id)).map((r) => (
        <lineSegments key={`o-${r.id}`} position={[r.x, RH / 2, r.z]}>
          <edgesGeometry args={[new THREE.BoxGeometry(RW + 0.04, RH + 0.04, RD + 0.04)]} />
          <lineBasicMaterial color={flash.has(r.id) ? '#49c2e9' : '#e3e7ea'} />
        </lineSegments>
      ))}
    </>
  );
}

function Ghost({ pos, strong }: { pos: [number, number, number]; strong?: boolean }) {
  const geo = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(RW - 0.01, RH, RD)), []);
  return (
    <group position={[pos[0], RH / 2, pos[2]]}>
      <mesh><boxGeometry args={[RW - 0.01, RH, RD]} /><meshBasicMaterial color="#49c2e9" transparent opacity={strong ? 0.16 : 0.07} depthWrite={false} /></mesh>
      <lineSegments geometry={geo}><lineBasicMaterial color="#49c2e9" transparent opacity={0.8} /></lineSegments>
    </group>
  );
}

function BayPad({ id, free, hover, onEnter, onLeave, onUp }: { id: string; free: boolean; hover: boolean; onEnter?: () => void; onLeave?: () => void; onUp?: () => void }) {
  const t = useMemo(() => bayDecal(id, free), [id, free]);
  const [x, , z] = bayWorld(id);
  return (
    <mesh rotation-x={-Math.PI / 2} position={[x, 0.007, z]} onPointerOver={onEnter} onPointerOut={onLeave} onPointerUp={onUp}>
      <planeGeometry args={[RW - 0.02, RD - 0.02]} />
      <meshBasicMaterial map={t} transparent opacity={hover ? 1 : 0.85} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function Labels({ state, d, racks, flash }: { state: UIState; d: Display; racks: RackStatus[]; flash: Set<string> }) {
  const sch = d.res('schedule');
  const moved = racks.filter((r) => sch.terms.placements.some((p) => p.rackId === r.rackId));
  const out: React.ReactNode[] = [];
  if (moved.length) {
    const r0 = moved[0];
    const bays = sch.terms.placements.map((p) => p.bay);
    const cx = bays.map(bayWorld).reduce((a, b) => a + b[0], 0) / bays.length;
    const com = r0.transitions.find((t) => t.state === 'commissioned');
    const acc = r0.transitions.find((t) => t.state === 'accepted');
    const atB = r0.site === 'B' && r0.state !== 'in_transit';
    const chg = moved.some((m) => flash.has(m.rackId));
    out.push(
      <Html key="grp" position={[cx, RH + 0.75, 0.2]} zIndexRange={[20, 0]}>
        <div className={`tag3d ${atB ? '' : 'proposed'} ${chg ? 'chg' : ''}`} data-anchor="RACKS-B:state">
          <b>{moved.map((m) => m.rackId).join(', ')}</b> → {bays.join(', ')}{' '}
          <span className="pips" style={{ color: '#e3e7ea' }}>{[1, 2, 3, 4].map((i) => <i key={i} className={RACK_STATE_STEP[r0.state] >= i ? 'on' : ''} />)}</span>{' '}
          {atB ? `${RACK_STATE_LABEL[r0.state]} since ${fmtDayShort(r0.since)}` : r0.state === 'in_transit' ? 'In transit' : 'Proposed move 04 Jan'}
          <br />
          <span className="m">{com ? `Commissioning ${fmtDayShort(com.day)}` : 'Commissioning after window'} · {acc ? `accepted ${fmtDayShort(acc.day)} (amendment)` : 'not accepted: MSA §4.2 needs all 8'}</span>
        </div>
      </Html>,
    );
  }
  for (const id of state.selectedRacks) {
    const r = racks.find((x) => x.rackId === id);
    if (!r || r.state === 'in_transit') continue;
    const [x] = bayWorld(r.bay);
    out.push(
      <Html key={id} position={[x, RH + 0.15, 0.6]} zIndexRange={[30, 0]}>
        <div className="tag3d">
          <b>{id}</b> {RACK_STATE_LABEL[r.state]}
          {state.selectedRacks.length === 1 && r.transitions.map((t, i) => (
            <div key={i} className={i < r.appliedThrough ? '' : 'm'}>{i < r.appliedThrough ? 'done' : 'next'} · {RACK_STATE_LABEL[t.state]} · {fmtDayShort(t.day)}</div>
          ))}
        </div>
      </Html>,
    );
  }
  return <>{out}</>;
}
