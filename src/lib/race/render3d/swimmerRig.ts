import * as THREE from "three";
import { bodyGeometry } from "./meshData";
import type { ArmPose, BodyPose, LegPose } from "./motion";
import { poolMaterial, SUN, type PoolUniforms } from "./shaders";
import { BONE_NAMES, BROW, EYE, JOINTS, MOUTH } from "./swimmerModel";

export type BoneName = (typeof BONE_NAMES)[number];
type P3 = readonly [number, number, number];

const PARENT: Record<BoneName, BoneName | null> = {
  pelvis: null, spine: "pelvis", chest: "spine", neck: "chest", head: "neck",
  clavR: "chest", armR: "clavR", foreR: "armR", twistR: "foreR", handR: "twistR",
  clavL: "chest", armL: "clavL", foreL: "armL", twistL: "foreL", handL: "twistL",
  thighR: "pelvis", shinR: "thighR", footR: "shinR",
  thighL: "pelvis", shinL: "thighL", footL: "shinL",
};
const jointOf = (name: BoneName): P3 => (name === "pelvis" ? [0, 0, 0] : JOINTS[name]!);
const length = (a: BoneName, b: BoneName) => Math.hypot(...jointOf(a).map((v, i) => v - jointOf(b)[i]!));
const UPPER = length("armR", "foreR");
const FORE = length("foreR", "handR");
const THIGH = length("thighR", "shinR");
const SHIN = length("shinR", "footR");

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const f = (n: number) => n.toFixed(5);

const BODY_HEADER = /* glsl */ `
uniform vec3 uSkin; uniform vec3 uAccent; uniform float uWet;
varying float vRegion;
float gSuit, gCap, gLens, gGasket, gSkin, gLip, gDrops;
float band(float d, float w){ float a = max(fwidth(d), 0.0004); return 1.0 - smoothstep(w - a, w + a, abs(d)); }
float side(float d){ float a = max(fwidth(d), 0.0004); return smoothstep(-a, a, d); }
void readBody(vec3 r){
  float az = abs(r.z);
  gLens = step(2.5, vRegion) * step(vRegion, 3.5);
  gGasket = step(3.5, vRegion);
  float bare = step(vRegion, 0.5);
  gCap = side((r.x - ${f(BROW[0])}) + (r.y - ${f(BROW[1])}) * 0.62) * step(0.6, r.x) * bare;
  // One-piece race suit: wide straps, open back, legs to just above the knee.
  float front = smoothstep(0.03, -0.03, r.y);
  float neck = mix(0.30 + 0.9 * max(0.0, az - 0.06), 0.424 + 13.5 * az * az, front);
  neck = min(neck, 0.70);
  float arm = 0.152 - 0.058 * smoothstep(0.33, 0.45, r.x);
  float body = side(neck - r.x) * side(r.x + 0.345);
  float strapBack = side(0.018 + 0.16 * abs(r.x - 0.37) - abs(az - 0.052)) * step(0.3, r.x) * side(0.53 - r.x) * (1.0 - front);
  float torso = step(az, 0.21) * side(arm + 0.6 * max(0.0, 0.36 - r.x) - az);
  gSuit = clamp(max(body * torso, strapBack), 0.0, 1.0) * step(r.x, 0.56) * bare;
  gSkin = (1.0 - gSuit) * (1.0 - gCap) * bare;
  vec2 m = vec2((r.x - ${f(MOUTH[0])}) / 0.0085, r.z / 0.023);
  gLip = gSkin * smoothstep(1.15, 0.75, length(m)) * step(r.y, ${f(MOUTH[1] + 0.03)}) * step(0.6, r.x);
}
`;

const BODY_COLOR = /* glsl */ `
  vec3 r = vRest;
  float az = abs(r.z);
  readBody(r);
  // Skin is never one color: mottling, and blood near the surface at the joints and face.
  float mottle = fbm(r.xy * 34.0 + r.z * 27.0);
  float warm = smoothstep(0.05, 0.0, abs(az - 0.45)) * step(0.3, r.x) * smoothstep(-0.03, 0.03, r.y)
    + smoothstep(0.055, 0.0, abs(r.x + 0.41)) * smoothstep(0.0, -0.05, r.y)
    + 0.8 * smoothstep(0.70, 0.86, az) + 0.8 * smoothstep(-0.8, -0.95, r.x);
  float cheek = smoothstep(0.034, 0.0, length(vec2(r.x - ${f(EYE[0] - 0.04)}, az - 0.038))) * step(r.y, -0.05);
  float nose = smoothstep(0.022, 0.0, length(vec2(r.x - ${f(EYE[0] - 0.036)}, az))) * step(r.y, ${f(EYE[1] + 0.01)});
  vec3 col = uSkin * (0.90 + 0.2 * mottle);
  col = mix(col, col * vec3(1.04, 0.80, 0.74), clamp(0.45 * warm + 0.5 * cheek + 0.45 * nose, 0.0, 0.6));
  col = mix(col, uSkin * vec3(0.86, 0.50, 0.47), gLip * 0.8);
  // Nails.
  float nail = smoothstep(0.862, 0.868, az) * step(-0.012, r.y);
  col = mix(col, vec3(0.86, 0.64, 0.56), nail * 0.45);
  // Suit: matte black knit with bonded seams and lane-colored side panels.
  float panel = side(0.022 + 0.018 * smoothstep(0.1, -0.3, r.x) - abs(r.y + 0.006 + 0.05 * smoothstep(0.0, 0.3, r.x))) * step(0.07, az) * step(r.x, 0.27);
  float seam = band(abs(r.y + 0.006 + 0.05 * smoothstep(0.0, 0.3, r.x)) - 0.0225 - 0.018 * smoothstep(0.1, -0.3, r.x), 0.0012) * step(0.07, az) * step(r.x, 0.27);
  float hem = band(r.x + 0.338, 0.0035);
  float knit = 0.5 + 0.5 * sin(r.x * 1500.0) * sin((r.z + r.y) * 1500.0);
  vec3 suit = vec3(0.011, 0.013, 0.02) * (0.8 + 0.4 * knit);
  suit = mix(suit, uAccent * 0.75, panel);
  suit = mix(suit, vec3(0.004), max(seam, hem));
  col = mix(col, suit, gSuit);
  vec3 capCol = uAccent * (0.94 + 0.1 * fbm(r.xz * 20.0));
  col = mix(col, capCol, gCap);
  // Head strap over the cap.
  float strapLine = band(r.x - ${f(EYE[0] + 0.002)} - (r.y - ${f(EYE[1])}) * 0.13, 0.0048) * step(0.6, r.x) * step(${f(EYE[1] + 0.028)}, r.y) * step(vRegion, 0.5);
  strapLine += band(r.x - ${f(EYE[0] + 0.022)} - (r.y - ${f(EYE[1])}) * 0.30, 0.0036) * step(0.6, r.x) * step(0.01, r.y) * step(vRegion, 0.5);
  strapLine = min(strapLine, 1.0);
  col = mix(col, vec3(0.012), max(strapLine, gGasket));
  col = mix(col, vec3(0.01, 0.022, 0.04), gLens);
  diffuseColor.rgb = col;
  gCap *= 1.0 - strapLine;
`;

const BODY_ROUGH = /* glsl */ `
  float beads = smoothstep(0.62, 0.74, vnoise(vRest.xz * 210.0 + vRest.y * 170.0)) * uWet;
  // Bigger drops cling to whatever has just come out of the water.
  float out_ = smoothstep(0.015, 0.09, vWorld.y) * smoothstep(0.75, 0.5, vWorld.y) * uWet;
  float cells = vnoise(vec2(vRest.z * 105.0 + vRest.y * 38.0, vRest.x * 120.0 - vRest.y * 95.0));
  gDrops = out_ * gSkin * smoothstep(0.76, 0.88, cells) * smoothstep(9.0, 3.0, length(vViewPosition));
  float film = fbm(vRest.xz * 26.0 + vRest.y * 19.0);
  float skinRough = mix(0.60, 0.34 + 0.24 * film, uWet) - 0.10 * beads;
  roughnessFactor = mix(skinRough, 0.06, gDrops);
  roughnessFactor = mix(roughnessFactor, mix(0.72, 0.42 + 0.2 * film, uWet), gSuit);
  roughnessFactor = mix(roughnessFactor, 0.26 + 0.12 * film, gCap);
  roughnessFactor = mix(roughnessFactor, 0.05, gLens);
  roughnessFactor = mix(roughnessFactor, 0.45, gGasket);
`;

/** A thin film of water over skin, suit and cap: sharp highlights above a softer surface. */
const BODY_COAT = /* glsl */ `
  float sheet = 0.55 + 0.45 * smoothstep(0.35, 0.65, fbm(vRest.xz * 9.0 + vRest.y * 12.0));
  material.clearcoat = clamp(uWet * sheet * (gSkin * 0.75 + gSuit * 0.22) + gCap * mix(0.35, 0.9, uWet) + gLens + gDrops, 0.0, 1.0);
  material.clearcoatRoughness = mix(mix(0.24, 0.12, sheet), 0.05, max(max(gLens, gDrops), gCap * 0.6));
`;

const BODY_NORMAL = /* glsl */ `
  {
    // Pores, water beads, cap wrinkles and knit, as a fine height map.
    float near = smoothstep(7.0, 1.5, length(vViewPosition));
    float h = gSkin * (0.00007 * vnoise(vRest.xz * 520.0 + vRest.y * 430.0) + 0.00022 * uWet * smoothstep(0.66, 0.8, vnoise(vRest.xz * 210.0 + vRest.y * 170.0)) + 0.0006 * gDrops)
      + gCap * 0.0012 * fbm(vec2(vRest.x * 26.0, vRest.z * 9.0 + vRest.y * 30.0))
      + gSuit * 0.0022 * fbm(vec2(vRest.x * 30.0, atan(vRest.y, abs(vRest.z)) * 2.4));
    h *= near;
    vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
    vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    normal = normalize(abs(det) * normal - grad);
  }
`;

const BODY_FINISH = /* glsl */ `
  float ndl = dot(wNormal, ${SUN});
  float ndv = max(0.0, dot(normalize(vViewPosition), normal));
  // Light bleeding through skin: a warm edge where shadow begins, a soft rim.
  float bleed = smoothstep(-0.45, 0.05, ndl) * (1.0 - smoothstep(0.05, 0.5, ndl));
  outgoingLight += gSkin * uSkin * vec3(0.17, 0.045, 0.02) * bleed;
  outgoingLight += gSkin * uSkin * vec3(0.22, 0.15, 0.13) * pow(1.0 - ndv, 3.0);
  outgoingLight += gSuit * vec3(0.035, 0.045, 0.06) * pow(1.0 - ndv, 2.5);
  // Mirrored goggles pick up the pool and the lights.
  vec3 mirror = reflect(-normalize(cameraPosition - vWorld), wNormal);
  vec3 seen = mix(vec3(0.02, 0.22, 0.34), vec3(0.75, 0.88, 1.0), smoothstep(-0.1, 0.65, mirror.y));
  outgoingLight += gLens * seen * (0.10 + 0.75 * pow(1.0 - ndv, 3.0));
`;

export class SwimmerRig {
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  private bones: THREE.Bone[] = [];
  private by = {} as Record<BoneName, THREE.Bone>;
  private accent = { value: new THREE.Color("#22d3ee") };
  private skin = { value: new THREE.Color("#d3a084") };
  private wet = { value: 1 };
  /** Hand shapes, right then left; see ArmPose.grip. */
  private grip = { value: new THREE.Vector2() };
  readonly ghost: boolean;

  constructor(uniforms: PoolUniforms, ghost: boolean) {
    this.ghost = ghost;
    for (const name of BONE_NAMES) {
      const b = new THREE.Bone();
      const at = jointOf(name);
      const parent = PARENT[name];
      const from = parent ? jointOf(parent) : ([0, 0, 0] as const);
      b.position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
      this.by[name] = b;
      this.bones.push(b);
    }
    for (const name of BONE_NAMES) {
      const parent = PARENT[name];
      if (parent) this.by[parent].add(this.by[name]);
    }
    const material = ghost
      ? new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0 })
      : new THREE.MeshPhysicalMaterial({ roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.15 });
    const own = { uSkin: this.skin, uAccent: this.accent, uWet: this.wet, uGrip: this.grip };
    const region = {
      vertexHeader: "attribute float aRegion; varying float vRegion; uniform vec2 uGrip;",
      // Shape the fingers in the rest pose, where the arms point straight out to the sides.
      vertex: `vRegion = aRegion;
        float finger = max(0.0, abs(position.z) - 0.775);
        if (finger > 0.0) {
          float grip = position.z > 0.0 ? uGrip.x : uGrip.y;
          float press = max(grip, 0.0), loose = max(-grip, 0.0);
          transformed.x += (position.x - 0.452) * smoothstep(0.0, 0.09, finger) * (0.18 * press - 0.10 * loose);
          transformed.y -= finger * finger * (1.0 * press + 4.2 * loose);
          transformed.z -= sign(position.z) * finger * finger * 1.3 * loose;
        }`,
    };
    if (ghost) {
      material.transparent = true;
      material.opacity = 0.5;
      poolMaterial(material, uniforms, {
        key: "ghost",
        uniforms: own,
        color: "diffuseColor.rgb = vec3(0.55, 0.85, 1.0);",
        finish: `float rim = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 1.8);
          outgoingLight = vec3(0.16, 0.55, 0.85) * 0.7 + vec3(0.75, 0.95, 1.0) * rim * 1.7;
          diffuseColor.a = 0.26 + 0.66 * rim;`,
      });
    } else {
      poolMaterial(material, uniforms, {
        key: "swimmer",
        header: BODY_HEADER,
        uniforms: own,
        color: BODY_COLOR,
        rough: BODY_ROUGH,
        normal: BODY_NORMAL,
        coat: BODY_COAT,
        finish: BODY_FINISH,
        ...region,
      });
    }
    this.mesh = new THREE.SkinnedMesh(bodyGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = !ghost;
    this.mesh.receiveShadow = !ghost;
    this.mesh.add(this.by.pelvis);
    // The skeleton records the rest pose here, so the bones must be placed first.
    this.mesh.updateMatrixWorld(true);
    this.mesh.bind(new THREE.Skeleton(this.bones), new THREE.Matrix4());
    this.root.add(this.mesh);
  }

  setLook(color: string, skin: string): void {
    this.accent.value.set(color);
    this.skin.value.set(skin);
  }

  head(out: THREE.Vector3): THREE.Vector3 {
    return this.by.head.getWorldPosition(out);
  }

  /** Where a joint, or a point part way to another one, is in the pool. */
  joint(name: BoneName, out: THREE.Vector3, toward?: BoneName, share = 0.5): THREE.Vector3 {
    out.setFromMatrixPosition(this.by[name].matrixWorld);
    return toward ? out.lerp(t1.setFromMatrixPosition(this.by[toward].matrixWorld), share) : out;
  }

  apply(pose: BodyPose, laneZ: number): void {
    const { root, by } = this;
    this.wet.value = pose.wet;
    this.grip.value.set(pose.arms[0].grip ?? 0, pose.arms[1].grip ?? 0);
    root.position.set(pose.x, pose.y, laneZ);
    root.quaternion
      .setFromAxisAngle(Y, pose.yaw)
      .multiply(q1.setFromAxisAngle(Z, pose.pitch))
      .multiply(q1.setFromAxisAngle(X, pose.roll));
    // The back bends and winds along its length, not at one hinge.
    by.spine.quaternion.setFromAxisAngle(Z, pose.spine * 0.5).multiply(q1.setFromAxisAngle(X, pose.wind * 0.45));
    by.chest.quaternion.setFromAxisAngle(Z, pose.spine * 0.5).multiply(q1.setFromAxisAngle(X, pose.wind * 0.55));
    for (const name of ["neck", "head"] as const)
      by[name].quaternion.setFromAxisAngle(X, pose.headRoll * 0.5).multiply(q1.setFromAxisAngle(Z, pose.headPitch * 0.5));

    // Chest frame in the world, for hands fixed to the pool.
    pa.copy(by.spine.position).applyQuaternion(root.quaternion).add(root.position);
    qa.copy(root.quaternion).multiply(by.spine.quaternion);
    pa.add(t1.copy(by.chest.position).applyQuaternion(qa));
    qa.multiply(by.chest.quaternion);
    this.arm("R", pose.arms[0], laneZ);
    this.arm("L", pose.arms[1], laneZ);
    this.leg("R", pose.legs[0], laneZ);
    this.leg("L", pose.legs[1], laneZ);
    root.updateMatrixWorld(true);
  }

  private arm(side: "R" | "L", arm: ArmPose, laneZ: number): void {
    const s = side === "R" ? 1 : -1;
    const { by } = this;
    const clav = by[`clav${side}`];
    const upper = by[`arm${side}`];
    const rest = restDir.set(0, 0, s);
    const shoulder = t2.copy(clav.position).add(upper.position);
    // Everything here is in chest space, relative to the relaxed shoulder.
    const target = t1.set(arm.wrist[0], arm.wrist[1], arm.wrist[2] * s);
    const plant = arm.plant;
    if (plant && plant.w > 0) {
      const local = t3.set(plant.x, plant.y, laneZ + 0.15 * s).sub(pa).applyQuaternion(q1.copy(qa).invert()).sub(shoulder);
      target.lerp(local, plant.w);
    }
    // The shoulder blade follows a reaching arm, adding length and a real shoulder line.
    const lift = q4.identity().slerp(q1.setFromUnitVectors(rest, dir.copy(target).normalize()), 0.2);
    clav.quaternion.copy(lift);
    const moved = t4.copy(upper.position).applyQuaternion(lift).add(clav.position);
    target.add(shoulder).sub(moved);
    const pole = t3.set(arm.pole[0], arm.pole[1], arm.pole[2] * s);
    solve(target, pole, UPPER, FORE, elbowAt);
    const up = q2.setFromUnitVectors(rest, dir.copy(elbowAt).normalize());
    const fore = q3.setFromUnitVectors(rest, dir.copy(target).sub(elbowAt).normalize());
    upper.quaternion.copy(lift).invert().multiply(up);
    by[`fore${side}`].quaternion.copy(up).invert().multiply(fore).multiply(q1.setFromAxisAngle(rest, arm.twist * 0.2));
    by[`twist${side}`].quaternion.setFromAxisAngle(rest, arm.twist * 0.55);
    by[`hand${side}`].quaternion.setFromAxisAngle(rest, arm.twist * 0.25).multiply(q1.setFromAxisAngle(X, arm.bend * s));
  }

  private leg(side: "R" | "L", leg: LegPose, laneZ: number): void {
    const s = side === "R" ? 1 : -1;
    const { by, root } = this;
    const thighBone = by[`thigh${side}`];
    // Feet a little inside the hips so the legs trail together.
    const target = t1.set(leg.ankle[0], leg.ankle[1], (leg.ankle[2] - 0.06) * s);
    const plant = leg.plant;
    if (plant && plant.w > 0) {
      const local = t2.set(plant.x, plant.y, laneZ + 0.1 * s).sub(root.position).applyQuaternion(q1.copy(root.quaternion).invert()).sub(thighBone.position);
      // Side-to-side follows the body, not the pool, so a mid-turn foot never crosses.
      if (Math.abs(local.z) >= 0.3) local.z = 0.05 * s;
      target.lerp(local, plant.w);
    }
    // Knees bend toward the front of the body, whichever way the thigh points.
    dir.copy(target).normalize();
    const pole = t3.set(-dir.y, dir.x, leg.kneeOut * s * 1.4);
    solve(target, pole, THIGH, SHIN, elbowAt);
    const at = JOINTS[`foot${side}`]!;
    const from = JOINTS[`thigh${side}`]!;
    const rest = restDir.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]).normalize();
    const thigh = q2.setFromUnitVectors(rest, dir.copy(elbowAt).normalize());
    const shin = q3.setFromUnitVectors(rest, dir.copy(target).sub(elbowAt).normalize());
    thighBone.quaternion.copy(thigh);
    by[`shin${side}`].quaternion.copy(thigh).invert().multiply(shin);
    by[`foot${side}`].quaternion
      .setFromAxisAngle(Y, -0.6 * leg.kneeOut * s)
      .multiply(q1.setFromAxisAngle(Z, leg.flex));
  }
}

const q1 = new THREE.Quaternion();
const q2 = new THREE.Quaternion();
const q3 = new THREE.Quaternion();
const q4 = new THREE.Quaternion();
const qa = new THREE.Quaternion();
const pa = new THREE.Vector3();
const t1 = new THREE.Vector3();
const t2 = new THREE.Vector3();
const t3 = new THREE.Vector3();
const t4 = new THREE.Vector3();
const dir = new THREE.Vector3();
const restDir = new THREE.Vector3();
const elbowAt = new THREE.Vector3();

/** Two-bone reach: clamps `target` to what the limb can touch and finds the middle joint. */
function solve(target: THREE.Vector3, pole: THREE.Vector3, a: number, b: number, joint: THREE.Vector3): void {
  const d = Math.max(Math.abs(a - b) + 0.02, Math.min(a + b - 0.002, target.length() || 0.001));
  target.setLength(d);
  dir.copy(target).normalize();
  pole.addScaledVector(dir, -pole.dot(dir));
  if (pole.lengthSq() < 1e-6) pole.set(0, 1, 0).addScaledVector(dir, -dir.y);
  pole.normalize();
  const along = (a * a - b * b + d * d) / (2 * d);
  joint.copy(dir).multiplyScalar(along).addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)));
}
