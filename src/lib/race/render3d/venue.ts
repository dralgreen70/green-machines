import * as THREE from "three";
import type { Course } from "../types";
import { hash01 } from "../render/pose";
import { BLOCK_TOP } from "./motion";
import { personGeometry } from "./meshData";
import { DEPTH, EDGE, LANES, LANE_W, POOL_W, laneCenter } from "./layout";
import { poolMaterial, type PoolUniforms } from "./shaders";

const DECK = 0.12;

const TILES = /* glsl */ `
float line(float d, float w){ return smoothstep(w + fwidth(d), w, abs(d)); }
float grid(vec2 p, float w){ vec2 g = abs(fract(p) - 0.5); vec2 f = fwidth(p); vec2 l = smoothstep(vec2(0.5 - w) - f, vec2(0.5 - w), g); return max(l.x, l.y) * clamp(1.0 - max(f.x, f.y) * 1.6, 0.0, 1.0); }
`;

function box(
  group: THREE.Object3D, material: THREE.Material,
  x0: number, x1: number, y0: number, y1: number, z0: number, z1: number
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), material);
  mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

function signTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext("2d")!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

interface Crowd {
  /** Everyone in their seat, the calmest first. */
  sit: THREE.InstancedMesh;
  /** The same people on their feet, the keenest first. */
  cheer: THREE.InstancedMesh;
  total: number;
}

/**
 * Stand up a share of the crowd. Each person is drawn once, seated or
 * standing, so a roaring crowd costs no more people than a quiet one.
 */
export function seatCrowd(venue: THREE.Group, share: number): void {
  const { sit, cheer, total } = venue.userData.crowd as Crowd;
  cheer.count = Math.min(total, Math.ceil(share * total));
  sit.count = total - cheer.count;
}

/** Everything that doesn't move: basin, deck, blocks, ropes, flags, stands. */
export function buildVenue(L: number, course: Course, uniforms: PoolUniforms): THREE.Group {
  const venue = new THREE.Group();
  const z0 = -EDGE;
  const z1 = POOL_W + EDGE;
  const wide = L > 30;

  /* ---- Basin ---- */
  const floor = poolMaterial(new THREE.MeshStandardMaterial({ color: "#4fa6cc", roughness: 0.7 }), uniforms, {
    key: `floor-${L}`,
    header: TILES,
    color: /* glsl */ `
      vec2 fp = vWorld.xz;
      float lane = mod(fp.y, ${LANE_W.toFixed(1)}) - ${(LANE_W / 2).toFixed(2)};
      float inside = step(0.0, fp.y) * step(fp.y, ${POOL_W.toFixed(1)});
      float stripe = line(lane, 0.125) * step(2.0, fp.x) * step(fp.x, ${(L - 2).toFixed(1)});
      float cross1 = line(lane, 0.5) * max(line(fp.x - 2.0, 0.125), line(fp.x - ${(L - 2).toFixed(1)}, 0.125));
      diffuseColor.rgb *= 1.0 - 0.13 * grid(fp * 4.0, 0.03);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.03, 0.09), max(stripe, cross1) * inside);`,
  });
  box(venue, floor, 0, L, -DEPTH - 0.2, -DEPTH, z0, z1);
  const wall = poolMaterial(new THREE.MeshStandardMaterial({ color: "#84c1d6", roughness: 0.6 }), uniforms, {
    key: `wall-${L}`,
    header: TILES,
    color: /* glsl */ `
      bool endWall = abs(wNormal0().x) > 0.5;
      vec2 wp2 = endWall ? vWorld.zy : vWorld.xy;
      diffuseColor.rgb *= 1.0 - 0.15 * grid(wp2 * 4.0, 0.03);
      if (endWall) {
        float lane = mod(vWorld.z, ${LANE_W.toFixed(1)}) - ${(LANE_W / 2).toFixed(2)};
        float pad = step(abs(lane), 1.15) * step(-0.6, vWorld.y) * step(vWorld.y, 0.06);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72, 0.52, 0.04), pad);
        float target = max(line(lane, 0.125) * step(vWorld.y, -0.2), line(vWorld.y + 0.45, 0.125) * step(abs(lane), 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.03, 0.09), target * step(0.0, vWorld.z) * step(vWorld.z, ${POOL_W.toFixed(1)}));
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.16, 0.36), step(0.0, vWorld.y) * step(vWorld.y, 0.075));`,
  });
  const base = wall.onBeforeCompile;
  wall.onBeforeCompile = (shader, renderer) => {
    base.call(wall, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace(
      "float line(",
      "vec3 wNormal0(){ return normalize(cross(dFdx(vWorld), dFdy(vWorld))); }\nfloat line("
    );
  };
  box(venue, wall, -0.3, 0, -DEPTH, DECK - 0.03, z0 - 0.3, z1 + 0.3);
  box(venue, wall, L, L + 0.3, -DEPTH, DECK - 0.03, z0 - 0.3, z1 + 0.3);
  box(venue, wall, 0, L, -DEPTH, DECK - 0.03, z0 - 0.3, z0);
  box(venue, wall, 0, L, -DEPTH, DECK - 0.03, z1, z1 + 0.3);

  /* ---- Deck ---- */
  const deck = poolMaterial(new THREE.MeshStandardMaterial({ color: "#5d7187", roughness: 0.32, metalness: 0.05 }), uniforms, {
    key: "deck",
    header: TILES,
    color: `diffuseColor.rgb *= 0.92 + 0.12 * fbm(vWorld.xz * 0.9);
      diffuseColor.rgb *= 1.0 - 0.16 * grid(vWorld.xz * 2.0, 0.02);
      roughnessTile = 0.6 + 0.6 * fbm(vWorld.xz * 1.7 + 9.0);`,
  });
  const deckBase = deck.onBeforeCompile;
  deck.onBeforeCompile = (shader, renderer) => {
    deckBase.call(deck, shader, renderer);
    shader.fragmentShader = shader.fragmentShader
      .replace("void main() {", "float roughnessTile = 1.0;\nvoid main() {")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor *= roughnessTile;");
  };
  const far = 16;
  box(venue, deck, -far, -0.3, -0.4, DECK, -far, POOL_W + far);
  box(venue, deck, L + 0.3, L + far, -0.4, DECK, -far, POOL_W + far);
  box(venue, deck, -0.3, L + 0.3, -0.4, DECK, -far, z0 - 0.3);
  box(venue, deck, -0.3, L + 0.3, -0.4, DECK, z1 + 0.3, POOL_W + far);
  const coping = new THREE.MeshStandardMaterial({ color: "#eef4f8", roughness: 0.5 });
  box(venue, coping, -0.32, 0.0, DECK - 0.03, DECK + 0.02, z0 - 0.3, z1 + 0.3);
  box(venue, coping, L, L + 0.32, DECK - 0.03, DECK + 0.02, z0 - 0.3, z1 + 0.3);
  box(venue, coping, 0, L, DECK - 0.03, DECK + 0.02, z0 - 0.3, z0);
  box(venue, coping, 0, L, DECK - 0.03, DECK + 0.02, z1, z1 + 0.3);

  /* ---- Starting blocks ---- */
  const metal = new THREE.MeshStandardMaterial({ color: "#1d2b3f", roughness: 0.35, metalness: 0.5 });
  const top = new THREE.MeshStandardMaterial({ color: "#0b1626", roughness: 0.85 });
  const trim = new THREE.MeshStandardMaterial({ color: "#2dd4a7", roughness: 0.4, emissive: "#0f8f6c", emissiveIntensity: 0.5 });
  for (let i = 0; i < LANES; i += 1) {
    const z = laneCenter(i);
    const group = new THREE.Group();
    box(group, metal, -0.72, -0.34, DECK, BLOCK_TOP - 0.06, z - 0.2, z + 0.2);
    box(group, top, -0.82, -0.06, BLOCK_TOP - 0.05, BLOCK_TOP, z - 0.3, z + 0.3);
    box(group, trim, -0.825, -0.055, BLOCK_TOP - 0.075, BLOCK_TOP - 0.05, z - 0.305, z + 0.305);
    const wedge = box(group, top, -0.84, -0.66, BLOCK_TOP, BLOCK_TOP + 0.05, z - 0.27, z + 0.27);
    wedge.rotation.z = -0.35;
    const number = signTexture(128, 128, (ctx) => {
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = "#0b1626";
      ctx.font = "900 104px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), 64, 72, 112);
    });
    const plate = new THREE.MeshStandardMaterial({ map: number, roughness: 0.6 });
    for (const front of [1, -1]) {
      const face = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.36), plate);
      face.position.set(front === 1 ? -0.335 : -0.725, 0.42, z);
      face.rotation.y = (front * Math.PI) / 2;
      group.add(face);
    }
    group.traverse((o) => (o.castShadow = true));
    venue.add(group);
  }

  /* ---- Lane ropes ---- */
  const profile = [
    [0.012, -0.075],
    [0.052, -0.06],
    [0.06, 0],
    [0.052, 0.06],
    [0.012, 0.075],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const bead = new THREE.LatheGeometry(profile, 9);
  bead.rotateZ(Math.PI / 2);
  const per = Math.floor(L / 0.158);
  const ropes = new THREE.InstancedMesh(
    bead,
    poolMaterial(new THREE.MeshStandardMaterial({ roughness: 0.35 }), uniforms, {
      key: "rope",
      vertex: `vec3 ropeAt = instanceMatrix[3].xyz;
        transformed.y += 0.014 * sin(ropeAt.x * 1.7 + uTime * 1.9 + ropeAt.z) + 0.008 * sin(ropeAt.x * 4.1 - uTime * 2.6);`,
    }),
    per * (LANES + 1)
  );
  const m = new THREE.Matrix4();
  const colour = new THREE.Color();
  const middle = ["#1d4ed8", "#1d4ed8", "#facc15", "#facc15"];
  let n = 0;
  for (let rope = 0; rope <= LANES; rope += 1) {
    const inner = rope === 4 || rope === 5 || rope === 6;
    for (let i = 0; i < per; i += 1) {
      const x = ((i + 0.5) / per) * L;
      m.makeTranslation(x, 0.012, rope * LANE_W);
      ropes.setMatrixAt(n, m);
      const end = x < 5 || x > L - 5;
      const block = Math.floor(i / 6) % 2 === 0;
      colour.set(end ? "#dc2626" : inner ? (block ? "#facc15" : "#fefce8") : block ? middle[0]! : "#f8fafc");
      ropes.setColorAt(n, colour);
      n += 1;
    }
  }
  ropes.frustumCulled = false;
  venue.add(ropes);

  /* ---- Backstroke flags ---- */
  const triangle = new THREE.BufferGeometry();
  triangle.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, -0.13, 0, 0, 0.13, 0, -0.34, 0], 3));
  triangle.computeVertexNormals();
  const count = Math.floor(POOL_W / 0.36);
  [5, L - 5].forEach((x) => {
    const flags = new THREE.InstancedMesh(
      triangle,
      new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8, transparent: true }),
      count
    );
    for (let i = 0; i < count; i += 1) {
      const u = (i + 0.5) / count;
      const sag = 0.22 * (4 * (u - 0.5) ** 2 - 1);
      m.makeTranslation(x, 2.45 + sag, u * POOL_W);
      flags.setMatrixAt(i, m);
      flags.setColorAt(i, colour.set(["#10b981", "#f8fafc", "#0ea5e9", "#f8fafc"][i % 4]!));
    }
    flags.name = "flags";
    flags.userData.x = x;
    flags.renderOrder = 4;
    venue.add(flags);
    for (const z of [-1, POOL_W + 1]) box(venue, metal, x - 0.03, x + 0.03, DECK, 2.6, z - 0.03, z + 0.03);
  });

  /* ---- Hall: panelled walls with tall windows, trusses, lamps ---- */
  const TOP = 13.6;
  const paint = (glow: boolean) =>
    signTexture(700, 1360, (ctx) => {
      // One 7 m bay, floor to ceiling, 100 px per metre.
      const y = (metres: number) => 1360 - metres * 100;
      ctx.fillStyle = glow ? "#000" : "#a9b4bd";
      ctx.fillRect(0, 0, 700, 1360);
      if (!glow) {
        ctx.fillStyle = "#c9d2d8";
        ctx.fillRect(0, y(5.2), 700, 190);
        ctx.fillStyle = "#0f5e6e";
        ctx.fillRect(0, y(3.3), 700, 330);
        ctx.strokeStyle = "rgba(255,255,255,0.10)";
        ctx.lineWidth = 2;
        for (let i = 0; i <= 28; i += 1) ctx.strokeRect(i * 25, y(3.3), 25, 330);
        for (let i = 0; i < 13; i += 1) ctx.strokeRect(0, y(3.3) + i * 25, 700, 25);
        ctx.fillStyle = "#2dd4a7";
        ctx.fillRect(0, y(3.42), 700, 14);
        ctx.fillStyle = "rgba(15,23,42,0.18)";
        for (const at of [0, 233, 466]) ctx.fillRect(at, 0, 4, y(3.4));
        ctx.fillStyle = "#6d7a86";
        ctx.fillRect(-14, 0, 28, 1360);
        ctx.fillRect(686, 0, 28, 1360);
      }
      const sky = ctx.createLinearGradient(0, y(11.1), 0, y(6));
      sky.addColorStop(0, glow ? "#dcefff" : "#cfe8fb");
      sky.addColorStop(1, glow ? "#8fb4cc" : "#eaf5fc");
      ctx.fillStyle = sky;
      ctx.fillRect(50, y(11.1), 600, 510);
      ctx.fillStyle = glow ? "#10161c" : "#4b5a68";
      for (const at of [46, 196, 346, 496, 642]) ctx.fillRect(at, y(11.15), 9, 520);
      for (const at of [11.15, 9.4, 7.7, 6.05]) ctx.fillRect(46, y(at), 606, 9);
    });
  const wallMap = paint(false);
  const wallGlow = paint(true);
  const hallWall = (width: number, x: number, z: number, turn: number) => {
    const map = wallMap.clone();
    const glow = wallGlow.clone();
    for (const texture of [map, glow]) {
      texture.wrapS = THREE.RepeatWrapping;
      texture.repeat.x = Math.round(width / 7);
      texture.needsUpdate = true;
    }
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, TOP),
      new THREE.MeshStandardMaterial({ map, roughness: 0.85, emissiveMap: glow, emissive: "#ffffff", emissiveIntensity: 1.05 })
    );
    mesh.position.set(x, TOP / 2 + DECK, z);
    mesh.rotation.y = turn;
    venue.add(mesh);
  };
  hallWall(L + 30, L / 2, -15, 0);
  hallWall(L + 30, L / 2, POOL_W + 15, Math.PI);
  hallWall(POOL_W + 30, -7.5, POOL_W / 2, Math.PI / 2);
  hallWall(POOL_W + 30, L + 15, POOL_W / 2, -Math.PI / 2);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(L + 30, POOL_W + 30), new THREE.MeshStandardMaterial({ color: "#2b333c", roughness: 1 }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(L / 2, TOP + DECK, POOL_W / 2);
  venue.add(ceiling);
  const strip = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.6, 4.9, 5.2) });
  for (let x = -6; x < L + 10; x += 5) {
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(0.35, POOL_W + 30), metal);
    beam.rotation.x = Math.PI / 2;
    beam.position.set(x + 2.5, TOP - 0.35, POOL_W / 2);
    venue.add(beam);
    for (let z = -4; z < POOL_W + 8; z += 7) {
      const lamp = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 4.6), strip);
      lamp.rotation.x = Math.PI / 2;
      lamp.position.set(x, TOP - 0.2, z);
      venue.add(lamp);
    }
  }

  const riser = new THREE.MeshStandardMaterial({ color: "#1b2c47", roughness: 0.9 });
  const seats: Array<[number, number, number, number]> = [];
  const ROWS = 9;
  for (let row = 0; row < ROWS; row += 1) {
    const y = 1.1 + row * 0.5;
    box(venue, riser, -8, L + 8, DECK, y, -6.2 - row * 0.95, -5.25 - row * 0.95);
    for (let x = -7.4; x < L + 7.4; x += 0.62) seats.push([x, y, -6.05 - row * 0.95, 0]);
    box(venue, riser, L + 5.4 + row * 0.95, L + 6.35 + row * 0.95, DECK, y, -4.6, POOL_W + 6);
    for (let z = -3.8; z < POOL_W + 5.4; z += 0.62) seats.push([L + 6.15 + row * 0.95, y, z, 1]);
  }
  const people = seats.filter((_, i) => hash01(i, 3) > 0.16);
  const shirts = ["#2b5f8a", "#1f7a5c", "#d9dde0", "#b8683a", "#27365c", "#9c3b3b", "#c9a63f", "#5b6672", "#234a38", "#8c97a1", "#20242b", "#7a4b6b"];
  const dress = (key: string, how: "still" | "seated" | "cheering") => {
    const material = poolMaterial(new THREE.MeshStandardMaterial({ roughness: 0.88 }), uniforms, {
      key,
      uniforms: { uCrowd: uniforms.uCrowd },
      vertexHeader: `uniform vec4 uCrowd; ${how === "cheering" ? "attribute float aNerve;" : ""} attribute float aRegion; varying float vRegion; varying float vFan;`,
      vertex: `vRegion = aRegion; vFan = fract(sin(instanceMatrix[3].x * 12.9 + instanceMatrix[3].z * 78.2) * 43758.5);
        ${
          how === "cheering"
            ? `// Jump and pump both arms, harder as the race heats up; rise from the seat rather than pop up.
        transformed.y += (0.02 + 0.11 * uCrowd.y * uCrowd.y + 0.13 * uCrowd.z) * max(0.0, sin(uCrowd.x * (5.0 + 3.0 * vFan) + vFan * 40.0));
        transformed.z += position.y > 0.5 ? (0.02 + 0.07 * uCrowd.y) * sin(uCrowd.x * (5.0 + 2.0 * vFan) + vFan * 9.0) : 0.0;
        transformed.y -= 0.6 * (1.0 - smoothstep(0.0, 0.04, uCrowd.w - aNerve));`
            : how === "seated"
              ? "transformed.x += max(0.0, position.y) * (0.05 * sin(uTime * 0.7 + vFan * 30.0) + 0.16 * uCrowd.y);"
              : "transformed.x += max(0.0, position.y) * 0.05 * sin(uTime * 0.7 + vFan * 30.0);"
        }`,
      header: "varying float vRegion; varying float vFan;",
      color: `float k = fract(vFan * 7.7), h = fract(vFan * 13.3);
        vec3 skin = k < 0.5 ? mix(vec3(0.62, 0.36, 0.24), vec3(0.76, 0.50, 0.38), k * 2.0) : mix(vec3(0.12, 0.055, 0.03), vec3(0.45, 0.24, 0.14), k * 2.0 - 1.0);
        vec3 hair = h < 0.45 ? vec3(0.02, 0.014, 0.01) : h < 0.75 ? vec3(0.10, 0.05, 0.025) : h < 0.9 ? vec3(0.36, 0.22, 0.09) : vec3(0.35, 0.34, 0.33);
        vec3 pants = h < 0.5 ? vec3(0.03, 0.05, 0.11) : vec3(0.05, 0.05, 0.055);
        if (vRegion > 2.5) diffuseColor.rgb = hair; else if (vRegion > 1.5) diffuseColor.rgb = skin; else if (vRegion > 0.5) diffuseColor.rgb = pants;`,
    });
    return material;
  };
  type Person = [x: number, y: number, z: number, turn: number, id: number];
  const place = (kind: "sit" | "cheer" | "stand", list: Person[], clothes: string[], up: number): THREE.InstancedMesh => {
    const how = kind === "sit" ? "seated" : kind === "cheer" ? "cheering" : "still";
    const mesh = new THREE.InstancedMesh(personGeometry(kind), dress(`people-${kind}`, how), list.length);
    if (kind === "cheer") mesh.geometry.setAttribute("aNerve", new THREE.InstancedBufferAttribute(Float32Array.from(list, (_, i) => i / list.length), 1));
    // Looks go by person, not by place in the list, so nobody changes shirt on standing up.
    list.forEach(([x, y, z, turn, i], at) => {
      const size = 0.86 + 0.2 * hash01(i, 21);
      m.makeRotationY(turn + (hash01(i, 22) - 0.5) * 0.7);
      m.scale(new THREE.Vector3(size, size, size));
      m.setPosition(x + (hash01(i, 5) - 0.5) * 0.18, y + up * size, z);
      mesh.setMatrixAt(at, m);
      mesh.setColorAt(at, colour.set(clothes[Math.floor(hash01(i, 7) * clothes.length)]!));
    });
    mesh.name = "people";
    mesh.frustumCulled = false;
    venue.add(mesh);
    return mesh;
  };
  const keenest = people
    .map(([x, y, z, side], i): Person => [x, y, z, side ? Math.PI : -Math.PI / 2, i])
    .sort((a, b) => hash01(a[4], 9) - hash01(b[4], 9));
  venue.userData.crowd = {
    cheer: place("cheer", keenest, shirts, 0.88),
    sit: place("sit", [...keenest].reverse(), shirts, 0.1),
    total: keenest.length,
  } satisfies Crowd;
  const crew: Array<[number, number, number, number]> = [];
  for (const x of [1.5, L * 0.3, L * 0.62, L - 1.5]) crew.push([x, DECK, -2.1, -Math.PI / 2], [x + 0.8, DECK, POOL_W + 2.2, Math.PI / 2]);
  for (const z of [-2.6, 6.2, 13.8, 21.2, POOL_W + 2.4]) crew.push([-5.6, DECK, z, 0]);
  place("stand", crew.map(([x, y, z, turn], i): Person => [x, y, z, turn, i]), ["#e8ebee", "#e8ebee", "#dfe5ea"], 0.9);

  /* ---- Banners ---- */
  const banner = signTexture(2048, 160, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 2048, 0);
    g.addColorStop(0, "#065f46");
    g.addColorStop(0.5, "#0c4a6e");
    g.addColorStop(1, "#065f46");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 2048, 160);
    ctx.font = "900 92px system-ui, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    const unit = course === "SCY" ? "25 YARDS" : `${L} METERS`;
    ["LANEREEL", unit, "LANEREEL", "EVERY SWIM, REPLAYED"].forEach((text, i) => {
      ctx.fillStyle = i % 2 ? "#a7f3d0" : "#f8fafc";
      ctx.fillText(text, 220 + i * 490 + (i === 3 ? 90 : 0), 84, i === 3 ? 440 : 400);
    });
  });
  const board = new THREE.MeshStandardMaterial({ map: banner, roughness: 0.6, emissive: "#ffffff", emissiveMap: banner, emissiveIntensity: 0.35 });
  const repeat = wide ? 2 : 1;
  for (let i = 0; i < repeat; i += 1) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry((L + 6) / repeat, 1), board);
    side.position.set(-3 + ((L + 6) / repeat) * (i + 0.5), 0.72, -5.2);
    venue.add(side);
  }
  const end = new THREE.Mesh(new THREE.PlaneGeometry(POOL_W + 4, 1), board);
  end.position.set(L + 5.35, 0.72, POOL_W / 2);
  end.rotation.y = -Math.PI / 2;
  venue.add(end);
  return venue;
}
