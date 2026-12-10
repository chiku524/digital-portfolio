import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Procedural reef life. Everything is generated once at load (no model downloads),
 * merged into a single geometry per kind and drawn with instancing.
 * Local conventions: flora grows up +Y from y = -0.5 (to match the existing piece
 * layout); fish are 1 unit long, nose toward +X.
 */

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Keep only position/normal (+ optional color / part) so merges line up. */
function clean(geo: THREE.BufferGeometry, shade = 1, part?: number) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  for (const key of Object.keys(g.attributes)) {
    if (key !== "position" && key !== "normal") g.deleteAttribute(key);
  }
  const n = g.attributes.position.count;
  const color = new Float32Array(n * 3).fill(shade);
  g.setAttribute("color", new THREE.BufferAttribute(color, 3));
  if (part !== undefined) g.setAttribute("part", new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
  return g;
}

function shadeByHeight(geo: THREE.BufferGeometry, low: number, high: number, y0: number, y1: number) {
  const pos = geo.attributes.position;
  const col = geo.attributes.color;
  for (let i = 0; i < pos.count; i += 1) {
    const t = THREE.MathUtils.clamp((pos.getY(i) - y0) / (y1 - y0), 0, 1);
    const v = low + (high - low) * t * t;
    col.setXYZ(i, v, v, v);
  }
}

function segment(from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, sides: number) {
  const dir = to.clone().sub(from);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(r1, r0, len, sides, 1, true);
  geo.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  geo.applyQuaternion(q);
  geo.translate(from.x, from.y, from.z);
  return geo;
}

/** Staghorn / finger coral: recursive, gently curving branches with rounded joints and pale growing tips. */
export function branchingCoral(kind: "staghorn" | "finger", lite: boolean) {
  const rand = rng(kind === "staghorn" ? 11 : 23);
  const parts: THREE.BufferGeometry[] = [];
  const maxDepth = kind === "staghorn" ? (lite ? 2 : 3) : 2;
  const kids = kind === "staghorn" ? 3 : 2;
  const sides = lite ? 4 : 6;
  // Each limb is two short sub-segments with a slight upward bend, so branches read as grown, not stacked pipes.
  const limb = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r0: number, r1: number) => {
    const bend = new THREE.Vector3((rand() - 0.5) * 0.22, 0.2, (rand() - 0.5) * 0.22);
    const midDir = dir.clone().add(bend.clone().multiplyScalar(0.5)).normalize();
    const mid = from.clone().addScaledVector(midDir, len * 0.5);
    const endDir = dir.clone().add(bend).normalize();
    const to = mid.clone().addScaledVector(endDir, len * 0.5);
    const rm = (r0 + r1) / 2;
    // Slight overlap at the elbow hides the seam without spending triangles on a joint.
    parts.push(clean(segment(from, mid.clone().addScaledVector(midDir, rm * 0.5), r0, rm, sides)));
    parts.push(clean(segment(mid, to, rm, r1, sides)));
    return { to, dir: endDir };
  };
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
    const rTip = r * (depth === maxDepth ? 0.5 : 0.74);
    const { to, dir: out } = limb(from, dir, len, r, rTip);
    if (depth === maxDepth) {
      const cap = new THREE.SphereGeometry(rTip * 1.12, sides, 3);
      cap.translate(to.x, to.y, to.z);
      parts.push(clean(cap));
      return;
    }
    for (let k = 0; k < kids; k += 1) {
      const spin = (k / kids) * Math.PI * 2 + rand() * 1.2;
      const tilt = 0.3 + rand() * 0.45;
      const axis = new THREE.Vector3(Math.cos(spin), 0, Math.sin(spin)).cross(out).normalize();
      const next = out.clone().applyAxisAngle(axis, tilt).normalize();
      next.y = Math.max(next.y, 0.3);
      grow(to.clone().addScaledVector(out, -rTip * 0.4), next.normalize(), len * (0.68 + rand() * 0.16), rTip, depth + 1);
    }
  };
  const trunks = kind === "staghorn" ? 3 : 4;
  for (let i = 0; i < trunks; i += 1) {
    const a = (i / trunks) * Math.PI * 2 + rand() * 0.4;
    const dir = new THREE.Vector3(Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35).normalize();
    const base = new THREE.Vector3(Math.cos(a) * 0.05, -0.5, Math.sin(a) * 0.05);
    grow(base, dir, kind === "staghorn" ? 0.44 : 0.5, kind === "staghorn" ? 0.06 : 0.095, 1);
  }
  const geo = mergeGeometries(parts)!;
  geo.computeBoundingBox();
  shadeByHeight(geo, 0.55, 1.2, -0.5, geo.boundingBox!.max.y);
  return geo;
}

/** Table coral: a short stalk carrying a wavy, layered plate with radial growth ridges. */
export function tableCoral(lite: boolean) {
  const rand = rng(89);
  const parts: THREE.BufferGeometry[] = [];
  const stalk = new THREE.CylinderGeometry(0.07, 0.12, 0.42, lite ? 6 : 10, 1, true);
  stalk.translate(0, -0.29, 0);
  parts.push(clean(stalk, 0.55));
  const radial = lite ? 22 : 40;
  const rings = lite ? 4 : 7;
  const tiers = [
    { y: -0.08, r: 0.62, lift: 0.1 },
    { y: 0.02, r: 0.4, lift: 0.08 },
  ];
  const phase = rand() * 6;
  for (const tier of tiers) {
    const ringGeo = new THREE.RingGeometry(0.02, tier.r, radial, rings);
    ringGeo.rotateX(-Math.PI / 2);
    const pos = ringGeo.attributes.position;
    const shade = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const d = Math.hypot(x, z) / tier.r;
      const a = Math.atan2(z, x);
      const wobble = 1 + Math.sin(a * 5 + phase) * 0.07 + Math.sin(a * 11 + phase * 2) * 0.03;
      pos.setX(i, x * wobble);
      pos.setZ(i, z * wobble);
      pos.setY(i, tier.y + d * d * tier.lift + Math.sin(a * 7 + phase) * 0.025 * d);
      const ridge = 0.86 + 0.14 * Math.abs(Math.sin(a * 26));
      const v = (0.7 + d * 0.45) * ridge;
      shade.set([v, v, v], i * 3);
    }
    ringGeo.deleteAttribute("uv");
    ringGeo.setAttribute("color", new THREE.BufferAttribute(shade, 3));
    ringGeo.computeVertexNormals();
    parts.push(ringGeo.toNonIndexed());
  }
  return mergeGeometries(parts)!;
}

/** Zoanthid / button-polyp cluster: a handful of small domed polyps hugging the rock. */
export function polypCluster(lite: boolean) {
  const rand = rng(97);
  const parts: THREE.BufferGeometry[] = [];
  const count = lite ? 5 : 9;
  for (let i = 0; i < count; i += 1) {
    const a = i * 2.399963;
    const d = Math.sqrt(i / count) * 0.16;
    const r = 0.045 + rand() * 0.03;
    const polyp = new THREE.SphereGeometry(r, lite ? 5 : 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.62);
    polyp.scale(1, 0.7, 1);
    polyp.translate(Math.cos(a) * d, 0, Math.sin(a) * d);
    const g = clean(polyp);
    shadeByHeight(g, 0.7, 1.25, 0, r * 0.7);
    parts.push(g);
  }
  return mergeGeometries(parts)!;
}

/** Brain coral: a flattened dome with meandering grooves carved in and shaded dark. */
export function brainCoral(lite: boolean, hero = true) {
  let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.55, hero ? (lite ? 3 : 5) : lite ? 2 : 4);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  geo = mergeVertices(geo);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i).normalize();
    const s =
      Math.sin(v.x * 17 + Math.sin(v.z * 13) * 1.8 + Math.sin(v.y * 9)) *
      Math.sin(v.z * 17 + Math.sin(v.x * 11) * 1.8);
    const ridge = 1 - Math.abs(s);
    const groove = Math.pow(ridge, 3);
    const r = 0.55 * (1 - groove * 0.06);
    v.multiplyScalar(r);
    if (v.y < 0) v.y *= 0.3;
    pos.setXYZ(i, v.x, v.y, v.z);
    const shade = 1 - groove * 0.55;
    colors.set([shade, shade, shade], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Sea fan (gorgonian): a flat lace of forking, cross-linked branches. */
export function seaFan(lite: boolean) {
  const rand = rng(37);
  const parts: THREE.BufferGeometry[] = [];
  const depthMax = lite ? 4 : 5;
  const grow = (from: THREE.Vector3, angle: number, len: number, r: number, depth: number) => {
    const to = from.clone().add(new THREE.Vector3(Math.sin(angle) * len, Math.cos(angle) * len, (rand() - 0.5) * 0.02));
    parts.push(clean(segment(from, to, r, r * 0.78, 3)));
    if (depth >= depthMax) return;
    const spread = 0.32 + rand() * 0.2;
    grow(to, angle - spread, len * 0.8, r * 0.78, depth + 1);
    grow(to, angle + spread, len * 0.8, r * 0.78, depth + 1);
  };
  grow(new THREE.Vector3(0, -0.55, 0), 0, 0.28, 0.035, 1);
  const geo = mergeGeometries(parts)!;
  geo.computeBoundingBox();
  const box = geo.boundingBox!;
  const sx = 1 / Math.max(0.001, box.max.x - box.min.x);
  const sy = 1.15 / Math.max(0.001, box.max.y - box.min.y);
  geo.scale(sx, sy, 1);
  geo.translate(0, -0.55 - box.min.y * sy, 0);
  shadeByHeight(geo, 0.7, 1.1, -0.55, 0.6);
  return geo;
}

/** Anemone: a soft column crowned with a ring of tapering tentacles. */
export function anemone(lite: boolean) {
  const rand = rng(53);
  const parts: THREE.BufferGeometry[] = [];
  const column = new THREE.CylinderGeometry(0.2, 0.24, 0.16, 12, 1, false);
  column.translate(0, 0.08, 0);
  parts.push(clean(column, 0.55));
  const count = lite ? 22 : 44;
  for (let i = 0; i < count; i += 1) {
    const a = i * 2.399963;
    const ring = Math.sqrt((i + 0.5) / count) * 0.19;
    const from = new THREE.Vector3(Math.cos(a) * ring, 0.15, Math.sin(a) * ring);
    const out = 0.35 + (ring / 0.19) * 0.9;
    const dir = new THREE.Vector3(Math.cos(a) * out, 1, Math.sin(a) * out).normalize();
    const len = 0.26 + rand() * 0.16;
    const seg = clean(segment(from, from.clone().addScaledVector(dir, len), 0.022, 0.009, 4));
    shadeByHeight(seg, 0.75, 1.25, 0.15, 0.5);
    parts.push(seg);
  }
  const geo = mergeGeometries(parts)!;
  return geo;
}

/** A tuft of curved sea-grass blades rooted at y = 0. */
export function seaGrass(lite: boolean) {
  const rand = rng(71);
  const parts: THREE.BufferGeometry[] = [];
  const blades = lite ? 5 : 9;
  for (let i = 0; i < blades; i += 1) {
    const h = 0.45 + rand() * 0.55;
    const blade = new THREE.PlaneGeometry(0.045, h, 1, 5);
    blade.translate(0, h / 2, 0);
    const pos = blade.attributes.position;
    const lean = (rand() - 0.5) * 0.5;
    for (let k = 0; k < pos.count; k += 1) {
      const t = pos.getY(k) / h;
      pos.setX(k, pos.getX(k) * (1 - t * 0.85) + lean * t * t);
    }
    blade.rotateY(rand() * Math.PI);
    blade.translate((rand() - 0.5) * 0.25, 0, (rand() - 0.5) * 0.25);
    const g = clean(blade);
    shadeByHeight(g, 0.55, 1.1, 0, 1);
    parts.push(g);
  }
  const geo = mergeGeometries(parts)!;
  return geo;
}

/** Kelp: a ruffled ribbon frond from y = -0.5 to 0.5. */
export function kelpFrond(lite: boolean) {
  const seg = lite ? 10 : 18;
  const geo = new THREE.PlaneGeometry(0.2, 1, 2, seg);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const y = pos.getY(i);
    const t = y + 0.5;
    const edge = Math.abs(pos.getX(i)) / 0.1;
    pos.setX(i, pos.getX(i) * (0.4 + Math.sin(t * Math.PI) * 0.9));
    pos.setZ(i, Math.sin(t * 22) * 0.03 * edge + Math.sin(t * 4) * 0.05);
  }
  geo.computeVertexNormals();
  const g = clean(geo);
  shadeByHeight(g, 0.6, 1.1, -0.5, 0.5);
  return g;
}

/** Rock: noisy, smooth-shaded boulder with algae-tinted tops and dark crevices. */
export function rock(lite: boolean) {
  let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(0.55, lite ? 2 : 3);
  geo.deleteAttribute("normal");
  geo.deleteAttribute("uv");
  geo = mergeVertices(geo);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i).normalize();
    const n =
      Math.sin(v.x * 4.1 + 1.3) * Math.sin(v.y * 3.7 + 0.4) * Math.sin(v.z * 4.6 + 2.1) * 0.22 +
      Math.sin(v.x * 11 + v.z * 7) * 0.04;
    v.multiplyScalar(0.55 * (1 + n));
    if (v.y < -0.1) v.y = -0.1 + (v.y + 0.1) * 0.4;
    pos.setXYZ(i, v.x, v.y, v.z);
    const top = THREE.MathUtils.clamp(v.y / 0.4, 0, 1);
    const crevice = 0.75 + n * 1.2;
    colors.set([crevice * (1 - top * 0.25), crevice * (1 + top * 0.25), crevice * (1 - top * 0.1)], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Tube sponge: a cluster of tapered, open-mouthed tubes rooted at y = 0. */
export function tubeSponge(lite: boolean) {
  const rand = rng(131);
  const parts: THREE.BufferGeometry[] = [];
  const tubes = lite ? 3 : 5;
  const sides = lite ? 6 : 9;
  for (let i = 0; i < tubes; i += 1) {
    const a = (i / tubes) * Math.PI * 2 + rand();
    const d = i === 0 ? 0 : 0.1 + rand() * 0.06;
    const h = 0.35 + rand() * 0.5;
    const r = 0.055 + rand() * 0.03;
    const lean = new THREE.Vector3(Math.cos(a) * 0.25, 1, Math.sin(a) * 0.25).normalize();
    const from = new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d);
    const to = from.clone().addScaledVector(lean, h);
    const wall = clean(segment(from, to, r * 0.75, r * 1.25, sides));
    shadeByHeight(wall, 0.6, 1.15, 0, h);
    parts.push(wall);
    // Dark throat just inside the rim sells the hollow tube.
    const throat = new THREE.CircleGeometry(r * 1.1, sides);
    throat.rotateX(-Math.PI / 2);
    throat.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), lean));
    const inside = to.clone().addScaledVector(lean, -r * 0.5);
    throat.translate(inside.x, inside.y, inside.z);
    parts.push(clean(throat, 0.22));
  }
  return mergeGeometries(parts)!;
}

/** Starfish: five tapering arms lying flat, with a raised centre. */
export function starfish() {
  const arms = 5;
  const rings = 4;
  const verts: number[] = [0, 0.07, 0];
  const cols: number[] = [1.15, 1.15, 1.15];
  const idx: number[] = [];
  const n = arms * 2;
  for (let ring = 1; ring <= rings; ring += 1) {
    const t = ring / rings;
    for (let k = 0; k < n; k += 1) {
      const a = (k / n) * Math.PI * 2;
      const tip = k % 2 === 0;
      const r = tip ? t * 0.5 : t * 0.16;
      const y = tip ? 0.07 * (1 - t) * (1 - t) + 0.012 : 0.05 * (1 - t);
      verts.push(Math.cos(a) * r, y, Math.sin(a) * r);
      const v = tip ? 1.1 - t * 0.25 : 0.72;
      cols.push(v, v, v);
    }
  }
  for (let k = 0; k < n; k += 1) idx.push(0, 1 + ((k + 1) % n), 1 + k);
  for (let ring = 1; ring < rings; ring += 1) {
    for (let k = 0; k < n; k += 1) {
      const a = 1 + (ring - 1) * n + k;
      const b = 1 + (ring - 1) * n + ((k + 1) % n);
      const c = a + n;
      const d = b + n;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Sea urchin: a small dark test bristling with thin spines. */
export function urchin(lite: boolean) {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.SphereGeometry(0.09, 10, 6);
  body.scale(1, 0.7, 1);
  body.translate(0, 0.05, 0);
  parts.push(clean(body, 0.55));
  const spines = lite ? 22 : 46;
  const origin = new THREE.Vector3(0, 0.05, 0);
  for (let i = 0; i < spines; i += 1) {
    const y = 1 - (i / (spines - 1)) * 1.25;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const a = i * 2.399963;
    const dir = new THREE.Vector3(Math.cos(a) * rad, Math.max(y, -0.15), Math.sin(a) * rad).normalize();
    const spine = clean(segment(origin.clone().addScaledVector(dir, 0.06), origin.clone().addScaledVector(dir, 0.3), 0.009, 0.001, 3));
    const col = spine.attributes.color;
    const pos = spine.attributes.position;
    for (let k = 0; k < col.count; k += 1) {
      const t = THREE.MathUtils.clamp((origin.distanceTo(new THREE.Vector3(pos.getX(k), pos.getY(k), pos.getZ(k))) - 0.06) / 0.24, 0, 1);
      col.setXYZ(k, 0.7 + t * 0.6, 0.7 + t * 0.6, 0.7 + t * 0.6);
    }
    parts.push(spine);
  }
  return mergeGeometries(parts)!;
}

/**
 * Natural rock arch: an irregular tube swept along a slightly lopsided arc whose feet flare
 * and sink into the seabed. Rock body is shaded with crevices and algae; upward faces are
 * encrusted with the arch's accent coral colour. Returns the geometry plus crest points
 * (local space) where coral can be planted.
 */
export function rockArch(options: { seed: number; accent: string; lite: boolean; span?: number; height?: number; depth?: number }) {
  const rand = rng(options.seed);
  const span = options.span ?? 1.75;
  const height = options.height ?? 2.05;
  const depth = options.depth ?? 3.2;
  const lean = (rand() - 0.5) * 0.3;
  const ctrl: THREE.Vector3[] = [new THREE.Vector3(span + 0.22, -depth, 0), new THREE.Vector3(span + 0.08, -depth * 0.45, 0)];
  const arcSteps = 9;
  for (let i = 0; i <= arcSteps; i += 1) {
    const th = (i / arcSteps) * Math.PI;
    const x = Math.cos(th) * span * (1 + Math.sin(th * 2) * 0.06);
    const y = Math.pow(Math.sin(th), 0.8) * height + Math.sin(th) * Math.cos(th) * lean;
    ctrl.push(new THREE.Vector3(x, y, Math.sin(th * 2) * 0.12));
  }
  ctrl.push(new THREE.Vector3(-span - 0.1, -depth * 0.45, 0), new THREE.Vector3(-span - 0.26, -depth, 0));
  const curve = new THREE.CatmullRomCurve3(ctrl, false, "centripetal");
  const steps = options.lite ? 44 : 84;
  const sides = options.lite ? 9 : 16;
  const frames = curve.computeFrenetFrames(steps, false);
  const verts: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const crest: THREE.Vector3[] = [];
  const accent = new THREE.Color(options.accent);
  const rockA = new THREE.Color("#6f7d78");
  const rockB = new THREE.Color("#3a474d");
  const algae = new THREE.Color("#5f8a5a");
  const sand = new THREE.Color("#9c9a84");
  const p = new THREE.Vector3();
  const off = new THREE.Vector3();
  const c = new THREE.Color();
  const ph = [rand() * 6, rand() * 6, rand() * 6];
  for (let i = 0; i <= steps; i += 1) {
    const u = i / steps;
    curve.getPointAt(u, p);
    const n = frames.normals[i];
    const b = frames.binormals[i];
    // Thick, flared feet; narrower, slightly pinched crown.
    const foot = THREE.MathUtils.smoothstep(-p.y, -0.4, 1.6);
    const base = 0.26 + foot * 0.26 + Math.sin(u * 9 + ph[0]) * 0.03;
    for (let k = 0; k < sides; k += 1) {
      const a = (k / sides) * Math.PI * 2;
      off.copy(n).multiplyScalar(Math.cos(a)).addScaledVector(b, Math.sin(a) * 1.22);
      const wx = p.x + off.x;
      const wy = p.y + off.y;
      const wz = p.z + off.z;
      const lump =
        Math.sin(wx * 3.1 + ph[1]) * Math.sin(wy * 2.7 + ph[2]) * Math.sin(wz * 3.3 + ph[0]) * 0.34 +
        Math.sin(wx * 9.5 + wz * 7.1 + wy * 4) * 0.07 +
        Math.sin(a * 3 + u * 21) * 0.05;
      const r = base * (1 + lump);
      const vx = p.x + off.x * r;
      const vy = p.y + off.y * r;
      const vz = p.z + off.z * r;
      verts.push(vx, vy, vz);
      // Colour: rock with dark crevices; algae and accent encrustation on upward faces.
      const up = off.y / Math.max(0.001, off.length());
      const crevice = THREE.MathUtils.clamp(0.72 + lump * 1.6, 0.35, 1.15);
      // Sedimentary banding gives the rock a layered, weathered read.
      const strata = 0.5 + 0.5 * Math.sin(vy * 6.5 + Math.sin(vx * 1.7 + ph[1]) * 0.8);
      c.copy(rockB).lerp(rockA, THREE.MathUtils.clamp(0.35 + lump * 2 + strata * 0.45, 0, 1));
      c.lerp(sand, THREE.MathUtils.smoothstep(strata, 0.82, 1) * 0.3);
      const growth = THREE.MathUtils.smoothstep(up, -0.05, 0.6) * THREE.MathUtils.smoothstep(vy, -2.2, -0.2);
      const patch = 0.5 + 0.5 * Math.sin(vx * 5.3 + ph[1]) * Math.sin(vz * 4.1 + vy * 3.3 + ph[2]);
      c.lerp(algae, growth * 0.4);
      c.lerp(accent, growth * THREE.MathUtils.smoothstep(patch, 0.25, 0.6) * 0.9);
      c.multiplyScalar(crevice);
      colors.push(c.r, c.g, c.b);
    }
    const every = options.lite ? 4 : 7;
    if (u > 0.26 && u < 0.74 && i % every === 2) {
      crest.push(new THREE.Vector3(p.x, p.y + base * 0.8, p.z + (rand() - 0.5) * base));
    }
  }
  for (let i = 0; i < steps; i += 1) {
    for (let k = 0; k < sides; k += 1) {
      const a = i * sides + k;
      const b2 = i * sides + ((k + 1) % sides);
      const c2 = (i + 1) * sides + k;
      const d = (i + 1) * sides + ((k + 1) % sides);
      index.push(a, c2, b2, b2, c2, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return { geometry: geo, crest };
}

export type Species = "clown" | "tang" | "angel" | "chromis";

const BODY: Record<Species, { h: number; w: number; dorsal: number; tail: number; fork: number }> = {
  clown: { h: 0.46, w: 0.26, dorsal: 0.12, tail: 0.22, fork: 0.02 },
  tang: { h: 0.66, w: 0.18, dorsal: 0.1, tail: 0.3, fork: 0.1 },
  angel: { h: 0.82, w: 0.15, dorsal: 0.24, tail: 0.3, fork: 0 },
  chromis: { h: 0.4, w: 0.2, dorsal: 0.08, tail: 0.26, fork: 0.12 },
};

function fin(points: [number, number][], z: number, part = 1) {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const geo = new THREE.ShapeGeometry(shape, 4);
  geo.translate(0, 0, z);
  return clean(geo, 1, part);
}

/** A fish: tapered laterally-flattened body, forked tail, dorsal/anal/pectoral fins and eyes. */
export function fish(species: Species, lite: boolean) {
  const b = BODY[species];
  const body = new THREE.SphereGeometry(0.5, lite ? 14 : 22, lite ? 10 : 16);
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const taper = x < 0 ? 1 + x * 1.25 : 1 - x * x * 0.6;
    const hump = 1 + Math.max(0, pos.getY(i)) * 0.15;
    pos.setXYZ(i, x * 0.92, pos.getY(i) * b.h * taper * hump, pos.getZ(i) * b.w * taper);
  }
  body.computeVertexNormals();
  const parts: THREE.BufferGeometry[] = [clean(body, 1, 0)];
  const t = b.tail;
  parts.push(
    fin(
      [
        [-0.4, 0.02],
        [-0.42 - t, t * 0.95],
        [-0.38 - t + b.fork, 0],
        [-0.42 - t, -t * 0.95],
        [-0.4, -0.02],
      ],
      0,
    ),
  );
  const top = b.h * 0.42;
  const d = b.dorsal;
  parts.push(
    fin(
      [
        [0.22, top * 0.9],
        [0.08, top + d],
        [-0.22, top + d * (species === "angel" ? 1.4 : 0.8)],
        [-0.42, top * 0.2],
        [-0.3, top * 0.6],
      ],
      0,
    ),
  );
  parts.push(
    fin(
      [
        [0.02, -top * 0.85],
        [-0.12, -top - d * (species === "angel" ? 1.1 : 0.5)],
        [-0.38, -top * 0.35],
        [-0.3, -top * 0.6],
      ],
      0,
    ),
  );
  for (const side of [1, -1]) {
    const pec = fin(
      [
        [0.18, 0],
        [0.02, 0.06],
        [-0.04, -0.06],
      ],
      0,
    );
    pec.rotateX(side * 1.1);
    pec.translate(0, -b.h * 0.08, side * b.w * 0.38);
    parts.push(pec);
    const eye = new THREE.SphereGeometry(0.05, 8, 6);
    eye.scale(1, 1, 0.5);
    eye.translate(0.31, b.h * 0.07, side * b.w * 0.36);
    parts.push(clean(eye, 1, 2));
  }
  const geo = mergeGeometries(parts)!;
  return geo;
}
