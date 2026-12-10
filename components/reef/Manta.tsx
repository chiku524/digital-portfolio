"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { oceanMotion, oceanTime } from "./materials";

/** Manta body: a swept diamond of wings (span along z, nose toward +x) with cephalic fins and a whip tail. */
function mantaGeometry(lite: boolean) {
  const span = lite ? 14 : 26;
  const chord = lite ? 6 : 10;
  const verts: number[] = [];
  const cols: number[] = [];
  const idx: number[] = [];
  for (let side = 0; side < 2; side += 1) {
    // Top (0) and belly (1) skins share the outline so the ray has thickness at the spine.
    for (let i = 0; i <= span; i += 1) {
      const s = (i / span) * 2 - 1;
      const a = Math.abs(s);
      const lead = 0.55 - a * 0.25 - a * a * 0.75;
      const trail = -0.5 + a * a * 0.15 + a * 0.12;
      for (let k = 0; k <= chord; k += 1) {
        const t = k / chord;
        const x = lead + (trail - lead) * t;
        const thick = Math.sin(t * Math.PI) * (1 - a) * (1 - a) * (side === 0 ? 0.11 : -0.05);
        verts.push(x, thick, s * 1.15);
        const v = side === 0 ? 0.16 + (1 - a) * 0.06 : 0.92 - t * 0.1;
        cols.push(v, v * 1.05, v * 1.15);
      }
    }
  }
  const row = chord + 1;
  const skin = (span + 1) * row;
  for (let side = 0; side < 2; side += 1) {
    for (let i = 0; i < span; i += 1) {
      for (let k = 0; k < chord; k += 1) {
        const a = side * skin + i * row + k;
        const b = a + 1;
        const c = a + row;
        const d = c + 1;
        if (side === 0) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  geo.setIndex(idx);
  // Tail and the two rolled cephalic fins.
  const extra: Array<[THREE.BufferGeometry, number]> = [];
  const tail = new THREE.CylinderGeometry(0.004, 0.022, 1.1, 5, 1);
  tail.rotateZ(Math.PI / 2);
  tail.translate(-1.0, 0.01, 0);
  extra.push([tail, 0.14]);
  for (const z of [0.13, -0.13]) {
    const fin = new THREE.CylinderGeometry(0.02, 0.045, 0.22, 6, 1);
    fin.rotateZ(-Math.PI / 2);
    fin.translate(0.62, -0.01, z);
    extra.push([fin, 0.2]);
  }
  const parts = extra.map(([g, shade]) => {
    const n = g.toNonIndexed();
    n.deleteAttribute("uv");
    n.deleteAttribute("normal");
    n.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n.attributes.position.count * 3).fill(shade), 3));
    return n;
  });
  const wings = geo.toNonIndexed();
  const all = [wings, ...parts];
  const total = all.reduce((sum, g) => sum + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of all) {
    pos.set(g.attributes.position.array as Float32Array, o * 3);
    col.set(g.attributes.color.array as Float32Array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("color", new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
}

function mantaMaterial() {
  const mat = new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 0.5, side: THREE.DoubleSide });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = oceanTime;
    shader.uniforms.uMotion = oceanMotion;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nuniform float uMotion;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        float w = abs(position.z);
        float flap = sin(uTime * 1.5 - w * 1.4 + position.x * 0.8);
        transformed.y += flap * w * w * 0.26 * uMotion;
        transformed.z *= 1.0 - abs(flap) * w * 0.05 * uMotion;
        float tailW = smoothstep(-0.5, -1.5, position.x);
        transformed.y += sin(uTime * 1.1 + position.x * 3.0) * tailW * 0.06 * uMotion;`,
      );
  };
  mat.customProgramCacheKey = () => "reef-manta";
  return mat;
}

/** A manta ray gliding slow laps above the kelp forest. A new resident; it leaves the other sea life alone. */
export default function Manta({ lite }: { lite: boolean }) {
  const ref = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => mantaGeometry(lite), [lite]);
  const material = useMemo(() => mantaMaterial(), []);
  useLayoutEffect(
    () => () => {
      geometry.dispose();
      material.dispose();
    },
    [geometry, material],
  );
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const a = oceanTime.value * 0.085;
    const x = Math.sin(a) * 6;
    const z = -56 + Math.cos(a) * 7;
    mesh.position.set(x, -0.9 + Math.sin(a * 2.3) * 0.45, z);
    // Heading follows the lap; bank gently into the turn.
    mesh.rotation.set(0, 0, 0);
    mesh.rotateY(Math.atan2(Math.sin(a) * 7, Math.cos(a) * 6));
    mesh.rotateX(-0.22);
    mesh.rotateZ(Math.cos(a * 2.3) * 0.08);
  });
  return <mesh ref={ref} geometry={geometry} material={material} scale={1.5} frustumCulled={false} />;
}
