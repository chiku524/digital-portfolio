import { PROJECTS } from "@/content/portfolio";
import { writeStation, type V3 } from "./path";
import { corridorDistance, floorY, reefMask } from "./terrain";

export type Piece = {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  color: string;
};

export type Swimmer = {
  x: number;
  y: number;
  z: number;
  speed: number;
  phase: number;
  scale: number;
  color: string;
  dir: number;
  top: number;
};

export type Flock = {
  species: "clown" | "tang" | "angel" | "chromis";
  count: number;
  x: number;
  y: number;
  z: number;
  radius: number;
};

export type ReefData = {
  anemones: Piece[];
  grass: Piece[];
  flocks: Flock[];
  branches: Piece[];
  fans: Piece[];
  brains: Piece[];
  tips: Piece[];
  plates: Piece[];
  heroBrains: Piece[];
  sponges: Piece[];
  stars: Piece[];
  urchins: Piece[];
  kelp: Piece[];
  rocks: Piece[];
  fish: Swimmer[];
  bubbles: Swimmer[];
};

/**
 * Each colony draws from one harmonious palette (branches, fan, plate, polyps) instead of
 * cycling every hue, so the garden reads as curated rather than confetti.
 */
const PALETTES = [
  { branch: ["#ff6a4d", "#ff8f6b", "#ffb08a"], fan: "#ff6d9a", plate: "#e8a46c", polyp: "#ffc29a" },
  { branch: ["#ff4d88", "#ff7fae", "#d65cff"], fan: "#c86bff", plate: "#c98ab8", polyp: "#ff9fc8" },
  { branch: ["#2ec4b6", "#5fe0cf", "#4aa3ff"], fan: "#46d6c5", plate: "#7fb7a6", polyp: "#8ff5e0" },
  { branch: ["#ffb15a", "#ff7a3c", "#ffd27a"], fan: "#ff8f6b", plate: "#d9a25e", polyp: "#ffd97a" },
  { branch: ["#a77bff", "#e056ff", "#ff8fd8"], fan: "#7d5cff", plate: "#a993c9", polyp: "#d7b4ff" },
];
const BRAINS = ["#c98a5a", "#b3a067", "#d49a7a", "#9fae84", "#c47d8f", "#b98fb0"];
const SPONGES = ["#e8b23e", "#a877e6", "#f07f52", "#4fc0b0", "#d98a3a"];
const STARS = ["#ff7a3c", "#e0457b", "#f2b84b", "#6f7fe8", "#d94f3a"];
const URCHINS = ["#3a2a4a", "#2a2a3a", "#5a2a3a"];
const KELP = ["#147a5a", "#0e5e48", "#1f9a6a", "#0b4a3c"];
const ROCKS = ["#3a4e4c", "#2c3e44", "#4d615c"];
const ANEMONES = ["#ff9ec7", "#c7a6ff", "#9fffd0", "#ffd27a", "#ff8f8f"];
const GRASS = ["#2f8f5a", "#3c9e63", "#2a7a52", "#4a9a5a"];
const FISH = ["#ff8a3d", "#ffd15c", "#4cc3ff", "#f4f7f6", "#ff5fa2"];

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Low-frequency cell id so neighbouring corals share a palette (0..1). */
function fbmCell(x: number, z: number) {
  const v = Math.sin(x * 0.21 + 1.7) * Math.sin(z * 0.17 - 0.6) * 0.5 + 0.5;
  return Math.min(0.999, Math.max(0, v + Math.sin(x * 0.53 + z * 0.41) * 0.18));
}

function piece(
  x: number,
  y: number,
  z: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
  color: string,
): Piece {
  return { x, y, z, rx, ry, rz, sx, sy, sz, color };
}

export function buildReef(lite: boolean): ReefData {
  const rand = mulberry32(524);
  const branches: Piece[] = [];
  const fans: Piece[] = [];
  const brains: Piece[] = [];
  const tips: Piece[] = [];
  const plates: Piece[] = [];
  const kelp: Piece[] = [];
  const rocks: Piece[] = [];
  const fish: Swimmer[] = [];
  const bubbles: Swimmer[] = [];
  const spot: V3 = { x: 0, y: 0, z: 0 };
  const anemones: Piece[] = [];
  const grass: Piece[] = [];
  const flocks: Flock[] = [];

  const heroBrains: Piece[] = [];
  const sponges: Piece[] = [];
  const stars: Piece[] = [];
  const urchins: Piece[] = [];
  const pick = <T,>(list: T[]) => list[Math.floor(rand() * list.length)];
  // Corals follow the slope a little instead of all standing bolt upright.
  const seat = (x: number, z: number) => {
    const y = floorY(x, z);
    return { y, rx: (floorY(x, z + 0.4) - floorY(x, z - 0.4)) * 0.45, rz: -(floorY(x + 0.4, z) - floorY(x - 0.4, z)) * 0.45 };
  };

  const branch = (x: number, z: number, s: number, color: string) => {
    const g = seat(x, z);
    const sy = s * (0.75 + rand() * 0.75);
    const w = s * (0.55 + rand() * 0.6);
    branches.push(piece(x, g.y + 0.5 * sy - 0.06, z, g.rx + (rand() - 0.5) * 0.3, rand() * Math.PI * 2, g.rz + (rand() - 0.5) * 0.3, w, sy, w, color));
  };
  const brain = (x: number, z: number, s: number, hero = false) => {
    const g = seat(x, z);
    (hero ? heroBrains : brains).push(
      piece(x, g.y + (hero ? 0.25 : 0.1) * s, z, g.rx, rand() * Math.PI, g.rz, (0.9 + rand() * 0.5) * s, (0.55 + rand() * 0.3) * s, (0.85 + rand() * 0.4) * s, pick(BRAINS)),
    );
  };
  const fan = (x: number, z: number, s: number, color: string) => {
    const g = seat(x, z);
    const sy = s * (0.9 + rand() * 0.7);
    fans.push(piece(x, g.y + 0.55 * sy - 0.05, z, (rand() - 0.5) * 0.3, rand() * Math.PI, (rand() - 0.5) * 0.25, s * (0.7 + rand() * 0.6), sy, 1, color));
  };
  const plate = (x: number, z: number, s: number, color: string) => {
    const g = seat(x, z);
    const sy = s * (0.7 + rand() * 0.5);
    plates.push(piece(x, g.y + 0.48 * sy - 0.04, z, g.rx + (rand() - 0.5) * 0.2, rand() * Math.PI, g.rz + (rand() - 0.5) * 0.2, s, sy, s, color));
  };
  const flat = (list: Piece[], x: number, z: number, s: number, color: string, lift = 0.01) => {
    const g = seat(x, z);
    list.push(piece(x, g.y + lift, z, g.rx * 2.2, rand() * Math.PI * 2, g.rz * 2.2, s, s, s, color));
  };
  const tuft = (x: number, z: number) => {
    const s = 0.7 + rand() * 0.8;
    grass.push(piece(x, floorY(x, z) - 0.04, z, 0, rand() * Math.PI, 0, s, s * (0.8 + rand() * 0.8), s, pick(GRASS)));
  };
  const boulder = (x: number, z: number, s: number) => {
    rocks.push(piece(x, floorY(x, z) + 0.02, z, rand() * 0.4, rand() * 6, rand() * 0.4, s * (0.8 + rand() * 0.8), s * (0.45 + rand() * 0.5), s * (0.8 + rand() * 0.7), pick(ROCKS)));
  };

  // Hero colonies: a fuller cluster at every project station, grown straight out of the reef.
  PROJECTS.forEach((_, index) => {
    writeStation(index, spot);
    const { x, z } = spot;
    const pal = PALETTES[index % PALETTES.length];
    brain(x, z, 1, true);
    const count = lite ? 4 : 7;
    for (let k = 0; k < count; k += 1) {
      const ang = rand() * Math.PI * 2;
      const rad = 0.3 + rand() * 1.0;
      branch(x + Math.cos(ang) * rad, z + Math.sin(ang) * rad, 0.9 + rand() * 0.5, pal.branch[k % pal.branch.length]);
    }
    for (let k = 0; k < (lite ? 1 : 2); k += 1) {
      const ang = rand() * Math.PI * 2;
      fan(x + Math.cos(ang) * 0.75, z + Math.sin(ang) * 0.75, 1, k === 0 ? pal.fan : pal.branch[0]);
    }
    for (let k = 0; k < (lite ? 2 : 4); k += 1) {
      const ang = rand() * Math.PI * 2;
      const rad = 0.6 + rand() * 0.8;
      flat(tips, x + Math.cos(ang) * rad, z + Math.sin(ang) * rad, 0.7 + rand() * 0.5, pal.polyp);
    }
    const pa = rand() * Math.PI * 2;
    plate(x + Math.cos(pa) * 1.0, z + Math.sin(pa) * 1.0, 0.8 + rand() * 0.4, pal.plate);
    if (index % 2 === 0 || !lite) {
      const ang = rand() * Math.PI * 2;
      const ax = x + Math.cos(ang) * 1.15;
      const az = z + Math.sin(ang) * 1.15;
      const s = 0.85 + rand() * 0.5;
      anemones.push(piece(ax, floorY(ax, az) - 0.02, az, 0, rand() * Math.PI, 0, s, s * (0.9 + rand() * 0.3), s, pick(ANEMONES)));
    }
  });

  // The rest of the seabed: a jittered grid so coverage is even, with the reef mask
  // deciding where coral crowds in and where a sand groove stays open.
  const cell = lite ? 1.7 : 1.0;
  const halfW = 13;
  for (let gz = 12; gz > -94; gz -= cell) {
    for (let gx = -halfW; gx < halfW; gx += cell) {
      const x = gx + rand() * cell;
      const z = gz - rand() * cell;
      const mask = reefMask(x, z);
      const lane = corridorDistance(x, z);
      const far = Math.abs(x) > 8.5;
      const roll = rand();
      const kind = rand();
      const pal = PALETTES[Math.floor(fbmCell(x, z) * PALETTES.length) % PALETTES.length];
      if (mask < 0.35) {
        // Sand groove: sea grass, the odd boulder, starfish and urchins.
        if (roll < 0.3) tuft(x, z);
        else if (roll < 0.36) boulder(x, z, 0.5 + rand() * 0.5);
        else if (roll < 0.42 && !far) flat(stars, x, z, 0.35 + rand() * 0.3, pick(STARS), 0.015);
        else if (roll < 0.46 && !far) flat(urchins, x, z, 0.8 + rand() * 0.6, pick(URCHINS), 0);
        continue;
      }
      if (roll > (far ? 0.6 : 0.9)) continue;
      // Keep the swim lane to low growth so nothing blocks the camera.
      const low = lane < 1.4;
      const s = (low ? 0.45 : 0.75 + rand() * 0.55) * (far ? 1.3 : 1);
      if (kind < 0.3) branch(x, z, s * 0.95, pal.branch[Math.floor(rand() * pal.branch.length)]);
      else if (kind < 0.4) brain(x, z, s * (far ? 1.6 : 1.05));
      else if (kind < 0.53) plate(x, z, s, pal.plate);
      else if (kind < 0.62 && !low) fan(x, z, s * 0.95, rand() > 0.5 ? pal.fan : pal.branch[0]);
      else if (kind < 0.76) flat(tips, x, z, 0.7 + rand() * 0.7, pal.polyp);
      else if (kind < 0.84) flat(sponges, x, z, s * (0.55 + rand() * 0.35), pick(SPONGES), -0.02);
      else if (kind < 0.9) boulder(x, z, 0.6 + rand() * 0.7);
      else if (kind < 0.93 && !far) {
        const a = 0.8 + rand() * 0.5;
        anemones.push(piece(x, floorY(x, z) - 0.02, z, 0, rand() * Math.PI, 0, a, a * (0.9 + rand() * 0.3), a, pick(ANEMONES)));
      } else if (kind < 0.97) tuft(x, z);
      else if (!far) flat(rand() > 0.5 ? stars : urchins, x, z, 0.4 + rand() * 0.3, rand() > 0.5 ? pick(STARS) : pick(URCHINS), 0.02);
    }
  }

  const kelpCount = lite ? 20 : 46;
  for (let i = 0; i < kelpCount; i += 1) {
    const deep = i < kelpCount * 0.62;
    const z = deep ? -52 - rand() * 22 : 2 - rand() * 48;
    const x = (rand() - 0.5) * (deep ? 8 : 12);
    const height = 1.6 + rand() * 2.4;
    kelp.push(
      piece(
        x,
        floorY(x, z) - 0.05 + height * 0.5,
        z,
        (rand() - 0.5) * 0.15,
        rand() * Math.PI,
        (rand() - 0.5) * 0.15,
        0.7 + rand() * 0.5,
        height,
        0.7 + rand() * 0.5,
        KELP[i % KELP.length],
      ),
    );
  }

  const fishCount = lite ? 22 : 46;
  for (let i = 0; i < fishCount; i += 1) {
    fish.push({
      x: (rand() - 0.5) * 7.2,
      y: 1.35 - rand() * 4.8,
      z: 8 - rand() * 88,
      speed: 0.55 + rand() * 0.95,
      phase: rand() * Math.PI * 2,
      scale: 0.95 + rand() * 1.15,
      color: FISH[i % FISH.length],
      dir: rand() > 0.45 ? 1 : -1,
      top: 0,
    });
  }

  const bubbleCount = lite ? 14 : 28;
  for (let i = 0; i < bubbleCount; i += 1) {
    const base = -2 - rand() * 4;
    bubbles.push({
      x: (rand() - 0.5) * 10,
      y: base + rand() * 6,
      z: 4 - rand() * 74,
      speed: 0.25 + rand() * 0.55,
      phase: rand() * Math.PI * 2,
      scale: 0.35 + rand() * 0.8,
      color: "#e7fffb",
      dir: 1,
      top: base + 7 + rand() * 3,
    });
  }

  const clownHomes = lite ? 3 : 7;
  anemones.forEach((home, index) => {
    if (index % 2 !== 0 || flocks.length >= clownHomes) return;
    flocks.push({ species: "clown", count: lite ? 2 : 3, x: home.x, y: home.y + 0.45 * home.sy, z: home.z, radius: 0.45 });
  });
  const schools: Array<[Flock["species"], number, number, number]> = [
    ["chromis", lite ? 3 : 6, lite ? 7 : 14, 1.6],
    ["tang", lite ? 2 : 4, 3, 2.2],
    ["angel", lite ? 2 : 3, 2, 2.4],
  ];
  schools.forEach(([species, groups, count, radius], s) => {
    for (let g = 0; g < groups; g += 1) {
      const t = (g + 0.3 + s * 0.27) / groups;
      flocks.push({
        species,
        count,
        x: Math.sin(t * 17.2 + s) * 3.6,
        y: 0.4 - t * 4.6 + 0.7 + rand() * 0.9,
        z: 6 - t * 86,
        radius,
      });
    }
  });

  return { anemones, grass, flocks, branches, fans, brains, tips, plates, heroBrains, sponges, stars, urchins, kelp, rocks, fish, bubbles };
}
