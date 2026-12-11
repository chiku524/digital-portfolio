"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { reefEnv, uNight } from "./ambient";
import { Float } from "@react-three/drei/core/Float";
import { PerformanceMonitor } from "@react-three/drei/core/PerformanceMonitor";
import { Sparkles } from "@react-three/drei/core/Sparkles";
import * as THREE from "three";
import { PROJECTS } from "@/content/portfolio";
import { samplePose, writeStation, type V3 } from "./path";
import Effects from "./Effects";
import { buildReef, type Piece, type Swimmer } from "./reef-data";
import Fishes from "./Fish";
import SeaLife from "./SeaLife";
import {
  anemone,
  brainCoral,
  branchingCoral,
  kelpFrond,
  polypCluster,
  rock,
  rockArch,
  seaFan,
  seaGrass,
  starfish,
  tableCoral,
  tubeSponge,
  urchin,
} from "./geometry";
import Manta from "./Manta";
import { reefTerrain } from "./terrain";
import { floorMaterial, oceanMotion, oceanTime, reefMaterial } from "./materials";
import { beatIndex, clamp, reefScroll, smoothstep } from "./scroll";
import type { PerfTier } from "./perf";

/**
 * Right after the first frame, compiles the shaders of meshes that start hidden (turtle,
 * jellies), so a creature swimming into view mid-scroll never stalls a frame on a shader
 * compile. Visible meshes are already compiled by then, so only the hidden ones cost
 * anything, and it happens while the loading veil is still lifting.
 */
function Precompile() {
  const frames = useRef(0);
  useFrame(({ gl, scene, camera }) => {
    frames.current += 1;
    if (frames.current !== 2) return;
    gl.compileAsync(scene, camera).catch(() => undefined);
  });
  return null;
}

/**
 * Without the post-processing stack, tone map in the renderer instead so the reef keeps
 * the same filmic look (also covers desktops that drop effects when frame rate dips).
 */
function RendererToneMapping({ composer }: { composer: boolean }) {
  const get = useThree((state) => state.get);
  useLayoutEffect(() => {
    get().gl.toneMapping = composer ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  }, [get, composer]);
  return null;
}

const RAYS = [
  { position: [1.4, 6.2, 1.2], rotation: [0.15, 0.2, 0.35], scale: [1.1, 7.5, 1] },
  { position: [-1.8, 5.8, -0.4], rotation: [0.1, -0.4, -0.2], scale: [0.8, 6.4, 1] },
  { position: [0.2, 6.4, 3.4], rotation: [-0.05, 0.1, 0.5], scale: [1.4, 8, 1] },
] as const;

const ARCHES = [
  { position: [0.7, -3.35, -66], rotation: [0.06, 0.35, 0], color: "#ff6a45", seed: 101, span: 1.8, height: 2.1 },
  { position: [-0.8, -3.65, -71], rotation: [0.03, -0.2, 0.05], color: "#8a6cff", seed: 202, span: 1.65, height: 2.25 },
  { position: [0.45, -3.95, -76], rotation: [-0.03, 0.15, -0.03], color: "#2ec4b6", seed: 303, span: 1.9, height: 1.95 },
] as const;

/** Sculpted rock arches plus the coral growing along each crest (world-space pieces). */
function buildArches(lite: boolean) {
  const decor = { branches: [] as Piece[], fans: [] as Piece[], anemones: [] as Piece[], polyps: [] as Piece[] };
  const matrix = new THREE.Matrix4();
  const euler = new THREE.Euler();
  const world = new THREE.Vector3();
  const tint = new THREE.Color();
  const arches = ARCHES.map((arch) => {
    // Legs run down past the seabed so the arches stand rooted in the reef.
    const depth = arch.position[1] + 6.6;
    const { geometry, crest } = rockArch({ seed: arch.seed, accent: arch.color, lite, span: arch.span, height: arch.height, depth });
    euler.set(arch.rotation[0], arch.rotation[1], arch.rotation[2]);
    matrix.makeRotationFromEuler(euler).setPosition(arch.position[0], arch.position[1], arch.position[2]);
    const light = "#" + tint.set(arch.color).lerp(new THREE.Color("#ffffff"), 0.35).getHexString();
    crest.forEach((point, index) => {
      world.copy(point).applyMatrix4(matrix);
      const jitter = Math.sin(arch.seed * 7.3 + index * 12.9);
      const s = 0.42 + Math.abs(jitter) * 0.22;
      const piece = (sx: number, sy: number, color: string): Piece => ({
        x: world.x,
        y: world.y + 0.5 * sy - 0.06,
        z: world.z,
        rx: jitter * 0.12,
        ry: index * 2.4 + arch.seed,
        rz: -jitter * 0.12,
        sx,
        sy,
        sz: sx,
        color,
      });
      const kind = index % 4;
      if (kind === 0 || kind === 2) decor.branches.push(piece(s, s * 1.1, kind === 0 ? arch.color : light));
      else if (kind === 1) decor.fans.push(piece(s * 0.9, s * 1.2, light));
      else decor.anemones.push({ ...piece(s * 1.1, s, light), y: world.y - 0.02 });
      decor.polyps.push({ ...piece(s * 1.2, s * 1.2, light), y: world.y + 0.02, x: world.x + jitter * 0.12 });
    });
    return { ...arch, geometry };
  });
  return { arches, decor };
}

function Field({
  pieces,
  geometry,
  material,
}: {
  pieces: Piece[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh || pieces.length === 0) return;
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    pieces.forEach((item, index) => {
      dummy.position.set(item.x, item.y, item.z);
      dummy.rotation.set(item.rx, item.ry, item.rz);
      dummy.scale.set(item.sx, item.sy, item.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.setColorAt(index, color.set(item.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [pieces]);

  if (pieces.length === 0) return null;
  return (
    <instancedMesh
      ref={ref}
      args={[geometry, material, pieces.length]}
      frustumCulled={false}
    />
  );
}

/** Advances the shared clock that drives every swaying / swimming shader. */
/** Scene lights that follow the day/night blend (sun to moonlight). */
function TideLights() {
  const hemi = useRef<THREE.HemisphereLight>(null);
  const amb = useRef<THREE.AmbientLight>(null);
  const sun = useRef<THREE.DirectionalLight>(null);
  const fill = useRef<THREE.DirectionalLight>(null);
  const c = useMemo(
    () => ({
      sunDay: new THREE.Color("#fff6ea"),
      sunNight: new THREE.Color("#9fb4ff"),
      ambDay: new THREE.Color("#8fd0d4"),
      ambNight: new THREE.Color("#4a55b8"),
      skyDay: new THREE.Color("#c9fbff"),
      skyNight: new THREE.Color("#5a68c8"),
    }),
    [],
  );
  useFrame(() => {
    const n = reefEnv.night;
    const day = 1 - n;
    if (hemi.current) {
      hemi.current.intensity = 0.72 * (1.15 * day + 0.4 * n);
      hemi.current.color.copy(c.skyDay).lerp(c.skyNight, n);
    }
    if (amb.current) {
      amb.current.intensity = 0.38 * (1.15 * day + 0.55 * n);
      amb.current.color.copy(c.ambDay).lerp(c.ambNight, n);
    }
    if (sun.current) {
      sun.current.intensity = 2.4 * (1.12 * day + 0.28 * n);
      sun.current.color.copy(c.sunDay).lerp(c.sunNight, n);
    }
    if (fill.current) fill.current.intensity = 1.4 * (1.05 * day + 0.45 * n);
  });
  return (
    <>
      <hemisphereLight ref={hemi} args={["#c9fbff", "#16342c", 0.72]} />
      <ambientLight ref={amb} intensity={0.38} color="#8fd0d4" />
      <directionalLight ref={sun} position={[6, 14, 8]} intensity={2.4} color="#fff6ea" />
      <directionalLight ref={fill} position={[-8, 3, -14]} intensity={1.4} color="#3fe0c8" />
    </>
  );
}

function OceanClock({ reduced }: { reduced: boolean }) {
  useFrame((_, delta) => {
    const calm = reduced || reefScroll.reducedMotion ? 0.25 : 1;
    oceanMotion.value = calm;
    oceanTime.value += Math.min(delta, 0.05) * (0.6 + calm * 0.4);
  });
  return null;
}

function Bubbles({
  bubbles,
  geometry,
  material,
}: {
  bubbles: Swimmer[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const motion = useRef<Float32Array | null>(null);
  useLayoutEffect(() => {
    motion.current = Float32Array.from(bubbles.map((item) => item.y));
  }, [bubbles]);

  useFrame((_, delta) => {
    const mesh = ref.current;
    const positions = motion.current;
    if (!mesh || !positions) return;
    const dt = Math.min(delta, 0.05);
    const pace = (reefScroll.reducedMotion ? 0.2 : 1) * (1 + Math.abs(reefScroll.lean));
    for (let index = 0; index < bubbles.length; index += 1) {
      const item = bubbles[index];
      let y = positions[index] + item.speed * dt * pace;
      if (y > item.top) y = item.top - 7;
      positions[index] = y;
      dummy.position.set(item.x + Math.sin(y + item.phase) * 0.15, y, item.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(item.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });

  if (bubbles.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[geometry, material, bubbles.length]} frustumCulled={false} />
  );
}

function Water({ mobile }: { mobile: boolean }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  useFrame(({ clock }) => {
    if (material.current) material.current.uniforms.uTime.value = clock.elapsedTime;
  });
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 7.15, -6]}>
      <planeGeometry args={[90, 90, mobile ? 24 : 48, mobile ? 24 : 48]} />
      <shaderMaterial
        ref={material}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
        toneMapped={false}
        glslVersion={THREE.GLSL3}
        uniforms={{ uTime: { value: 0 }, uNight }}
        vertexShader={`
          uniform float uTime;
          out float vElev;
          void main() {
            vec3 p = position;
            float e = sin(p.x * 0.35 + uTime * 0.8) * 0.14 + cos(p.y * 0.28 + uTime * 0.65) * 0.09;
            p.z += e;
            vElev = e;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `}
        fragmentShader={`
          precision mediump float;
          uniform float uNight;
          in float vElev;
          out vec4 fragColor;
          void main() {
            vec3 deep = mix(vec3(0.05, 0.36, 0.44), vec3(0.03, 0.05, 0.2), uNight);
            vec3 crest = mix(vec3(0.84, 1.0, 0.98), vec3(0.42, 0.5, 0.82), uNight);
            vec3 col = mix(deep, crest, smoothstep(-0.04, 0.16, vElev));
            fragColor = vec4(col, 0.46);
          }
        `}
      />
    </mesh>
  );
}

function LightRays() {
  const mats = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    // Rays shimmer near the surface and dissolve as the dive goes deeper.
    const depth = 1 - smoothstep(reefScroll.progress * 3.2);
    mats.current.forEach((mat, index) => {
      if (!mat) return;
      const shimmer = reefScroll.reducedMotion ? 1 : 0.65 + Math.sin(time * 0.6 + index * 1.7) * 0.35;
      mat.opacity = 0.1 * shimmer * (0.25 + depth * 0.75) * (1 - reefEnv.night * 0.75);
    });
  });
  return (
    <>
      {RAYS.map((ray, index) => (
        <mesh key={ray.position.join("-")} position={ray.position} rotation={ray.rotation} scale={ray.scale}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial
            ref={(mat) => {
              mats.current[index] = mat;
            }}
            color="#e7fff8"
            transparent
            opacity={0.07}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
            side={THREE.DoubleSide}
            toneMapped={false}
          />
        </mesh>
      ))}
    </>
  );
}

function CameraRig({ mobile }: { mobile: boolean }) {
  const camera = useThree((state) => state.camera);
  const gl = useThree((state) => state.gl);
  const fog = useRef<THREE.Fog>(null);
  const desired = useRef(new THREE.Vector3(0, 8.9, 12.2));
  const look = useRef(new THREE.Vector3(0.5, 2.1, -1.6));
  const lookSmoothed = useRef(new THREE.Vector3(0.5, 2.1, -1.6));
  const booted = useRef(false);
  const posA = useRef<V3>({ x: 0, y: 0, z: 0 });
  const lookA = useRef<V3>({ x: 0, y: 0, z: 0 });
  const posB = useRef<V3>({ x: 0, y: 0, z: 0 });
  const lookB = useRef<V3>({ x: 0, y: 0, z: 0 });
  const station = useRef<V3>({ x: 0, y: 0, z: 0 });
  const blendPos = useRef(new THREE.Vector3());
  const blendLook = useRef(new THREE.Vector3());
  const shallow = useMemo(() => new THREE.Color("#0e6a80"), []);
  const mid = useMemo(() => new THREE.Color("#06344c"), []);
  const deep = useMemo(() => new THREE.Color("#070d16"), []);
  const sky = useMemo(() => new THREE.Color("#b7ebe8"), []);
  const fogColor = useMemo(() => new THREE.Color("#127888"), []);
  const nightTint = useMemo(() => new THREE.Color("#0b1240"), []);
  const daySky = useMemo(() => new THREE.Color("#4fd2d6"), []);
  const glow = useRef<THREE.PointLight>(null);

  useFrame((_, delta) => {
    const ranges = reefScroll.ranges;
    // Critically damped follow of scroll progress: the camera glides instead of snapping.
    const raw = reefScroll.progress;
    if (reefScroll.reducedMotion || !booted.current) reefScroll.smooth = raw;
    else reefScroll.smooth += (raw - reefScroll.smooth) * (1 - Math.exp(-Math.min(delta, 0.1) * 7));
    const progress = reefScroll.smooth;
    let id = "top";
    let t = 0;
    let blend = 0;
    let nextId = "top";

    if (ranges.length) {
      if (progress <= ranges[0].pinStart) {
        id = ranges[0].id;
      } else {
        for (let index = 0; index < ranges.length; index += 1) {
          const range = ranges[index];
          const upcoming = ranges[index + 1];
          if (progress <= range.pinEnd || !upcoming) {
            const span = Math.max(0.0001, range.pinEnd - range.pinStart);
            id = range.id;
            t = clamp((progress - range.pinStart) / span, 0, 1);
            break;
          }
          if (progress < upcoming.pinStart) {
            id = range.id;
            t = 1;
            const span = Math.max(0.0001, upcoming.pinStart - range.pinEnd);
            blend = clamp((progress - range.pinEnd) / span, 0, 1);
            nextId = upcoming.id;
            break;
          }
        }
      }
    }

    samplePose(id, t, mobile, posA.current, lookA.current);
    desired.current.set(posA.current.x, posA.current.y, posA.current.z);
    look.current.set(lookA.current.x, lookA.current.y, lookA.current.z);
    if (blend > 0) {
      const s = smoothstep(blend);
      samplePose(nextId, 0, mobile, posB.current, lookB.current);
      blendPos.current.set(posB.current.x, posB.current.y, posB.current.z);
      blendLook.current.set(lookB.current.x, lookB.current.y, lookB.current.z);
      desired.current.lerp(blendPos.current, s);
      look.current.lerp(blendLook.current, s);
    }

    const follow = reefScroll.reducedMotion ? 1 : 1 - Math.exp(-Math.min(delta, 0.1) * 10);
    const leanTarget = reefScroll.reducedMotion ? 0 : clamp(reefScroll.velocity / 4200, -1, 1);
    reefScroll.lean += (leanTarget - reefScroll.lean) * (1 - Math.exp(-delta * 5));
    const rush = Math.abs(reefScroll.lean);
    if (!reefScroll.reducedMotion) {
      desired.current.y -= rush * 0.42;
      desired.current.z -= rush * 0.9;
      desired.current.x += Math.sin(progress * 16) * 0.08 + reefScroll.lean * 0.28;
      look.current.y -= rush * 0.18;
    }
    if (reefScroll.intro > 0.0001) {
      // Page-load descent: start high above the surface and settle into frame.
      const k = reefScroll.intro;
      desired.current.y += k * 7.5;
      desired.current.z += k * 9;
      desired.current.x -= k * 2.2;
      look.current.y += k * 2.4;
    }
    if (!booted.current) {
      camera.position.copy(desired.current);
      lookSmoothed.current.copy(look.current);
      booted.current = true;
    } else {
      camera.position.lerp(desired.current, follow);
      lookSmoothed.current.lerp(look.current, follow);
    }
    camera.lookAt(lookSmoothed.current);
    camera.rotateZ(-reefScroll.lean * 0.055);

    const work = ranges.find((range) => range.id === "work");
    const project = beatIndex(progress, work, PROJECTS.length);
    writeStation(project, station.current);
    if (glow.current) {
      const glowFollow = 1 - Math.exp(-Math.min(delta, 0.1) * (6 + Math.abs(reefScroll.lean) * 8));
      glow.current.position.x += (station.current.x - glow.current.position.x) * glowFollow;
      glow.current.position.y += (station.current.y + 0.4 - glow.current.position.y) * glowFollow;
      glow.current.position.z += (station.current.z - glow.current.position.z) * glowFollow;
      glow.current.intensity = 46 + Math.abs(reefScroll.lean) * 30;
    }

    const fogNode = fog.current;
    if (fogNode) {
      const above = clamp((camera.position.y - 4.2) / 4.8, 0, 1);
      const depth = clamp((2.2 - camera.position.y) / 6.5, 0, 1);
      if (above > 0.02) {
        fogColor.copy(shallow).lerp(sky, above);
        fogNode.near = 8 + above * 6;
        fogNode.far = 26 + above * 18;
      } else {
        fogColor.copy(shallow).lerp(deep, depth);
        fogColor.lerp(mid, depth * 0.45);
        fogNode.near = 5.2 - depth * 1.5;
        fogNode.far = 17 - depth * 6;
      }
      // Day/night (eased by GSAP in ambient.ts): night pulls the water to a moonlit indigo,
      // day lifts it slightly brighter.
      const n = reefEnv.night;
      if (n > 0.001) fogColor.lerp(nightTint, n * 0.72);
      else fogColor.lerp(daySky, 0.12);
      fogNode.color.copy(fogColor);
      gl.setClearColor(fogColor);
    }
  });

  return (
    <>
      <fog ref={fog} attach="fog" args={["#127888", 8, 26]} />
      <pointLight
        ref={glow}
        position={[0, 0.6, -8]}
        color="#ffb199"
        intensity={46}
        distance={11}
        decay={2}
      />
    </>
  );
}

export default function ReefWorld({
  mobile,
  reduced,
  tier = "high",
  dpr,
}: {
  mobile: boolean;
  reduced: boolean;
  tier?: PerfTier;
  /** [min, max] pixel ratio; resolution steps down inside it when frame rate drops. */
  dpr: [number, number];
}) {
  // Low tier (or phones) get the lighter reef: fewer fish, kelp, bubbles and simpler meshes.
  const lite = mobile || tier === "low";
  // Post-processing is dropped automatically if the GPU can't hold frame rate. Phones skip
  // it outright: bloom and grain are several full-screen passes, the single biggest GPU cost
  // there (the CSS vignette and grain overlays still frame the scene).
  const [fx, setFx] = useState(true);
  const composer = fx && !lite;
  const setDpr = useThree((state) => state.setDpr);
  const reef = useMemo(() => buildReef(lite), [lite]);
  const rockArches = useMemo(() => buildArches(lite), [lite]);
  const geos = useMemo(
    () => ({
      branch: branchingCoral("staghorn", lite),
      finger: branchingCoral("finger", lite),
      fan: seaFan(lite),
      brain: brainCoral(lite, false),
      heroBrain: brainCoral(lite),
      floor: reefTerrain(lite),
      sponge: tubeSponge(lite),
      star: starfish(),
      urchin: urchin(lite),
      tip: polypCluster(lite),
      plate: tableCoral(lite),
      kelp: kelpFrond(lite),
      rock: rock(lite),
      anemone: anemone(lite),
      grass: seaGrass(lite),
      bubble: new THREE.SphereGeometry(0.08, 8, 6),
    }),
    [lite],
  );
  const mats = useMemo(
    () => ({
      coral: reefMaterial({ key: "coral", roughness: 0.78, sss: 0.16 }),
      brain: reefMaterial({ key: "brain", roughness: 0.86, sss: 0.1 }),
      fan: reefMaterial({
        key: "fan",
        roughness: 0.7,
        sss: 0.22,
        side: THREE.DoubleSide,
        sway: { amp: 0.06, freq: 0.8, base: -0.55, height: 1.15 },
      }),
      tip: reefMaterial({ key: "polyp", roughness: 0.42, sss: 0.5 }),
      plate: reefMaterial({ key: "plate", roughness: 0.8, sss: 0.12, side: THREE.DoubleSide }),
      arch: reefMaterial({ key: "arch", roughness: 0.9, sss: 0.1 }),
      kelp: reefMaterial({
        key: "kelp",
        roughness: 0.55,
        sss: 0.28,
        side: THREE.DoubleSide,
        sway: { amp: 0.32, freq: 0.7, base: -0.5, height: 1 },
      }),
      grass: reefMaterial({
        key: "grass",
        roughness: 0.6,
        sss: 0.2,
        side: THREE.DoubleSide,
        sway: { amp: 0.14, freq: 1.3, base: 0, height: 1 },
      }),
      anemone: reefMaterial({
        key: "anemone",
        roughness: 0.45,
        sss: 0.4,
        sway: { amp: 0.07, freq: 1.1, base: 0.15, height: 0.45 },
      }),
      rock: reefMaterial({ key: "rock", roughness: 0.95 }),
      floor: floorMaterial(uNight),
      sponge: reefMaterial({ key: "sponge", roughness: 0.75, sss: 0.2, side: THREE.DoubleSide }),
      critter: reefMaterial({ key: "critter", roughness: 0.6, sss: 0.12 }),
      bubble: new THREE.MeshPhysicalMaterial({
        color: "#e9fffb",
        transparent: true,
        opacity: 0.38,
        roughness: 0.04,
        clearcoat: lite ? 0 : 1,
        iridescence: lite ? 0 : 0.8,
        iridescenceIOR: 1.3,
        emissive: "#9ff6ea",
        emissiveIntensity: 0.55,
      }),
    }),
    [lite],
  );

  return (
    <PerformanceMonitor
      factor={1}
      flipflops={2}
      onChange={({ factor }) => setDpr(Math.round((dpr[0] + (dpr[1] - dpr[0]) * factor) * 100) / 100)}
      onDecline={() => setFx(false)}
      onFallback={() => {
        setFx(false);
        setDpr(dpr[0]);
      }}
    >
      <RendererToneMapping composer={composer} />
      <Precompile />
      <TideLights />
      <OceanClock reduced={reduced} />
      <CameraRig mobile={mobile} />
      <mesh geometry={geos.floor} material={mats.floor} frustumCulled={false} />
      <Water mobile={mobile} />
      <Field pieces={reef.rocks} geometry={geos.rock} material={mats.rock} />
      <Field pieces={reef.brains} geometry={geos.brain} material={mats.brain} />
      <Field pieces={reef.heroBrains} geometry={geos.heroBrain} material={mats.brain} />
      <Field pieces={reef.sponges} geometry={geos.sponge} material={mats.sponge} />
      <Field pieces={reef.stars} geometry={geos.star} material={mats.critter} />
      <Field pieces={reef.urchins} geometry={geos.urchin} material={mats.critter} />
      <Field pieces={reef.branches.filter((_, i) => i % 3 !== 0)} geometry={geos.branch} material={mats.coral} />
      <Field pieces={reef.branches.filter((_, i) => i % 3 === 0)} geometry={geos.finger} material={mats.coral} />
      <Field pieces={reef.anemones} geometry={geos.anemone} material={mats.anemone} />
      <Field pieces={reef.grass} geometry={geos.grass} material={mats.grass} />
      <Field pieces={reef.fans} geometry={geos.fan} material={mats.fan} />
      <Field pieces={reef.tips} geometry={geos.tip} material={mats.tip} />
      <Field pieces={reef.plates} geometry={geos.plate} material={mats.plate} />
      <Field pieces={reef.kelp} geometry={geos.kelp} material={mats.kelp} />
      <Fishes flocks={reef.flocks} lite={lite} />
      {reduced ? null : <SeaLife lite={lite} tier={tier} />}
      {reduced ? null : <Manta lite={lite} />}
      <Bubbles bubbles={reef.bubbles} geometry={geos.bubble} material={mats.bubble} />
      <LightRays />
      <Sparkles
        count={lite ? 50 : tier === "mid" ? 100 : 160}
        scale={[14, 12, 90]}
        position={[0, 0, -36]}
        size={mobile ? 1.6 : 2.2}
        speed={reduced ? 0 : 0.25}
        opacity={0.55}
        color="#d8fff6"
      />
      {rockArches.arches.map((arch) => (
        <mesh
          key={arch.seed}
          position={arch.position}
          rotation={arch.rotation}
          geometry={arch.geometry}
          material={mats.arch}
        />
      ))}
      <Field pieces={rockArches.decor.branches} geometry={geos.finger} material={mats.coral} />
      <Field pieces={rockArches.decor.fans} geometry={geos.fan} material={mats.fan} />
      <Field pieces={rockArches.decor.anemones} geometry={geos.anemone} material={mats.anemone} />
      <Field pieces={rockArches.decor.polyps} geometry={geos.tip} material={mats.tip} />
      {Array.from({ length: 6 }, (_, index) => {
        const angle = (index / 6) * Math.PI * 2;
        return (
          <mesh
            key={angle}
            position={[Math.cos(angle) * 2.3, -4.4, -80 + Math.sin(angle) * 1.3]}
          >
            <sphereGeometry args={[0.2, 8, 6]} />
            <meshStandardMaterial color="#123832" emissive="#7dffe1" emissiveIntensity={1.6} />
          </mesh>
        );
      })}
      <Float enabled={!reduced} speed={1.4} rotationIntensity={0.25} floatIntensity={0.45}>
        <mesh position={[1.7, 1.7, -1.4]}>
          <sphereGeometry args={[0.34, 7, 6]} />
          <meshStandardMaterial color="#ff6d9a" flatShading emissive="#ff8fb0" emissiveIntensity={0.25} />
        </mesh>
      </Float>
      <Float enabled={!reduced} speed={1.1} rotationIntensity={0.2} floatIntensity={0.35}>
        <mesh position={[-1.1, 1.25, -2.3]}>
          <icosahedronGeometry args={[0.28, 0]} />
          <meshStandardMaterial color="#ffb15a" flatShading emissive="#ffd39a" emissiveIntensity={0.2} />
        </mesh>
      </Float>
      {composer ? <Effects mobile={tier === "mid"} /> : null}
    </PerformanceMonitor>
  );
}
