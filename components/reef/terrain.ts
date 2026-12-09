import * as THREE from "three";
import { writeStation, type V3 } from "./path";

/**
 * The seabed: one continuous reef terrain that follows the dive from the shallows
 * down to the clearing. Everything on the floor (coral, kelp, critters) is seated
 * with `floorY`, so nothing floats and nothing sits on a separate "plot".
 */

function hash(ix: number, iz: number) {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in 0..1. */
export function noise2(x: number, z: number) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz);
  const b = hash(ix + 1, iz);
  const c = hash(ix, iz + 1);
  const d = hash(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x: number, z: number) {
  return noise2(x, z) * 0.55 + noise2(x * 2.1 + 17.3, z * 2.1 - 9.1) * 0.3 + noise2(x * 4.7 - 3.7, z * 4.7 + 21.9) * 0.15;
}

const sstep = (v: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// Depth profile along the dive (z, y). Sits just under the old colony ground level.
const PROFILE: Array<[number, number]> = [
  [16, -0.75],
  [-7, -1.0],
  [-51, -4.0],
  [-60, -4.75],
  [-68, -5.35],
  [-76, -5.75],
  [-92, -6.05],
  [-112, -6.2],
];

function profile(z: number) {
  if (z >= PROFILE[0][0]) return PROFILE[0][1];
  for (let i = 1; i < PROFILE.length; i += 1) {
    const [z1, y1] = PROFILE[i];
    if (z >= z1) {
      const [z0, y0] = PROFILE[i - 1];
      const t = sstep((z0 - z) / (z0 - z1), 0, 1);
      return y0 + (y1 - y0) * (t * 0.5 + ((z0 - z) / (z0 - z1)) * 0.5);
    }
  }
  return PROFILE[PROFILE.length - 1][1];
}

const spot: V3 = { x: 0, y: 0, z: 0 };

/** Approximate x of the camera when it passes depth z (follows the project stations). */
export function corridorX(z: number) {
  const t = (-7 - (z - 4.9)) / 44;
  if (t <= 0 || t >= 1) return 0.15;
  const edge = Math.min(1, Math.min(t, 1 - t) * 8);
  return (Math.sin(t * Math.PI * 3) * 3.8 - 0.9) * edge + 0.15 * (1 - edge);
}

/** Distance (in x) from the camera's swim lane. */
export function corridorDistance(x: number, z: number) {
  return Math.abs(x - corridorX(z));
}

/**
 * 0 = open sand channel, 1 = dense reef. Mostly reef, cut by a few winding sand
 * grooves the way a real spur-and-groove reef is.
 */
export function reefMask(x: number, z: number) {
  const n = fbm(x * 0.16 + 4.2, z * 0.11 - 1.7);
  const groove = Math.abs(noise2(x * 0.09 + 11.1, z * 0.07 + 3.3) - 0.5) * 2;
  return sstep(n, 0.3, 0.46) * sstep(groove, 0.06, 0.2);
}

export function floorY(x: number, z: number) {
  const base = profile(z);
  const mask = reefMask(x, z);
  const relief = (fbm(x * 0.33, z * 0.33) - 0.5) * 0.9 + (noise2(x * 1.3 + 5, z * 1.3) - 0.5) * 0.16;
  // Keep the swim lane low so the camera always has clearance; let the reef rise beside it.
  const lane = 0.35 + 0.65 * sstep(corridorDistance(x, z), 0.8, 3.2);
  const walls = sstep(Math.abs(x), 9, 24) * 4.2;
  return base + (relief + mask * 0.28) * lane + walls - (1 - mask) * 0.12;
}

/** Ground under a project station, for seating the hero colonies. */
export function stationGround(index: number) {
  writeStation(index, spot);
  return floorY(spot.x, spot.z);
}

const SAND = new THREE.Color("#b9ae8a");
const SAND_DARK = new THREE.Color("#8f8a70");
const ROCK = new THREE.Color("#5b6659");
const ROCK_DARK = new THREE.Color("#3c4844");
const TURF = new THREE.Color("#57804f");
const CRUSTS = ["#b3707f", "#b98658", "#8576ad", "#4f9a8e", "#b89a5c"].map((c) => new THREE.Color(c));

/** The seabed mesh, painted per-vertex: pale sand grooves, reef rock, turf and encrusting coral. */
export function reefTerrain(lite: boolean) {
  const width = 56;
  const z0 = 18;
  const z1 = -112;
  const sx = lite ? 70 : 140;
  const sz = lite ? 150 : 320;
  const geo = new THREE.PlaneGeometry(width, z0 - z1, sx, sz);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, 0, (z0 + z1) / 2);
  geo.deleteAttribute("uv");
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    pos.setY(i, floorY(x, z));
    const mask = reefMask(x, z);
    const grain = noise2(x * 2.6, z * 2.6);
    const ripple = 0.5 + 0.5 * Math.sin(z * 5.5 + Math.sin(x * 0.9) * 2.2);
    c.copy(SAND_DARK).lerp(SAND, 0.45 + ripple * 0.35 + grain * 0.2);
    if (mask > 0.01) {
      const rock = c.clone();
      rock.copy(ROCK_DARK).lerp(ROCK, grain * 0.7 + fbm(x * 0.8, z * 0.8) * 0.5);
      const turf = sstep(noise2(x * 0.7 + 31, z * 0.7 - 12), 0.52, 0.75);
      rock.lerp(TURF, turf * 0.55);
      // Encrusting coral: blotches of colour, each patch keeping one hue.
      const cell = noise2(x * 0.42 - 7.7, z * 0.42 + 2.2);
      const crust = sstep(noise2(x * 1.7 + 3.1, z * 1.7 + 8.8), 0.58, 0.7);
      rock.lerp(CRUSTS[Math.min(CRUSTS.length - 1, Math.floor(cell * CRUSTS.length))], crust * 0.42);
      c.lerp(rock, sstep(mask, 0.05, 0.6));
    }
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}
