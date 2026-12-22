import * as THREE from "three";
import type { CutLine } from "../project";
import { FLASH_SECONDS, standingShare } from "../render/drama";
import type { SceneInput } from "../render/scene";
import type { Course } from "../types";
import { Bloom } from "./bloom";
import type { Shot } from "./cameras";
import { waterContact } from "./contact";
import { swimmerEffects, type EffectSink } from "./effects";
import { hallEnvironment } from "./environment";
import { EDGE, POOL_W, laneCenter, skinTone } from "./layout";
import { bodyPose, HEAD_X } from "./motion";
import type { Quality } from "./quality";
import { Scoreboard } from "./scoreboard";
import { EdgeSmoother } from "./smooth";
import { NOISE, SUN } from "./shaders";
import { SwimmerRig } from "./swimmerRig";
import { buildVenue, seatCrowd } from "./venue";

const PAD = 1;

const SPRITE_VERTEX_HEAD = /* glsl */ `
attribute vec4 iPlace; // x, y, z, size
attribute vec2 iLook;  // strength, stretch
attribute vec3 iMove;  // velocity
varying vec2 vUv; varying float vAlpha; varying vec3 vAt;
`;

/** A pool of quads refilled every frame. */
class Sprites {
  readonly mesh: THREE.Mesh;
  private place: THREE.InstancedBufferAttribute;
  private look: THREE.InstancedBufferAttribute;
  private move: THREE.InstancedBufferAttribute;
  private geometry = new THREE.InstancedBufferGeometry();
  count = 0;

  constructor(readonly max: number, material: THREE.Material) {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.index = quad.index;
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    this.geometry.setAttribute("uv", quad.getAttribute("uv"));
    this.place = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.look = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("iPlace", this.place);
    this.geometry.setAttribute("iLook", this.look);
    this.move = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute("iMove", this.move);
    this.mesh = new THREE.Mesh(this.geometry, material);
    this.mesh.frustumCulled = false;
  }

  add(x: number, y: number, z: number, size: number, alpha: number, stretch = 1, vx = 0, vy = 0, vz = 0): void {
    if (this.count >= this.max || alpha <= 0.012) return;
    this.place.setXYZW(this.count, x, y, z, size);
    this.look.setXY(this.count, alpha, stretch);
    this.move.setXYZ(this.count, vx, vy, vz);
    this.count += 1;
  }

  flush(): void {
    this.geometry.instanceCount = this.count;
    this.place.clearUpdateRanges();
    this.look.clearUpdateRanges();
    this.move.clearUpdateRanges();
    this.move.addUpdateRange(0, this.count * 3);
    this.move.needsUpdate = true;
    this.place.addUpdateRange(0, this.count * 4);
    this.look.addUpdateRange(0, this.count * 2);
    this.place.needsUpdate = true;
    this.look.needsUpdate = true;
  }
}

/** Most swimmers and splashes that can push the water at once. */
const MOVERS = 14;

/** Height of the surface: hall chop, each swimmer's bow wave and wake, splash rings. */
const WAVE_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform vec3 uSpan; uniform float uTime; uniform vec2 uCount;
uniform vec4 uSwim[${MOVERS}]; uniform vec4 uRing[${MOVERS}];
void main(){
  vec2 p = vUv * uSpan.yz - uSpan.x;
  float t = uTime;
  float h = 0.0075 * sin(dot(p, vec2(0.9, 0.5)) * 1.9 + t * 1.6)
    + 0.006 * sin(dot(p, vec2(-0.6, 1.0)) * 2.7 + t * 2.1)
    + 0.0045 * sin(dot(p, vec2(0.3, -1.2)) * 4.3 - t * 2.9)
    + 0.003 * sin(dot(p, vec2(1.4, 0.7)) * 6.1 + t * 3.7);
  for (int i = 0; i < ${MOVERS}; i++) {
    if (float(i) >= uCount.x) break;
    vec4 s = uSwim[i];
    vec2 q = vec2((p.x - s.x) * s.z, p.y - s.y);
    if (q.x > 1.5 || q.x < -9.0 || abs(q.y) > 3.2) continue;
    float a = 0.050 * exp(-(q.x - 0.14) * (q.x - 0.14) * 16.0 - q.y * q.y * 8.0);
    a -= 0.052 * exp(-(q.x + 0.42) * (q.x + 0.42) * 7.0 - q.y * q.y * 14.0);
    a += 0.034 * exp(-(q.x + 1.55) * (q.x + 1.55) * 3.5 - q.y * q.y * 9.0);
    float d = max(0.0, 0.1 - q.x);
    float arm = abs(q.y) - 0.16 - d * 0.34;
    a += 0.034 * exp(-arm * arm * 26.0 / (1.0 + d * 0.8)) * cos(arm * 15.0) * exp(-d * 0.30) * (1.0 - exp(-d * 2.2));
    a += 0.016 * cos(d * 4.4) * exp(-q.y * q.y * 2.2 - d * 0.34) * smoothstep(1.2, 2.2, d);
    h += a * s.w;
  }
  for (int i = 0; i < ${MOVERS}; i++) {
    if (float(i) >= uCount.y) break;
    vec4 s = uRing[i];
    float d = length(p - s.xy) - s.z * 1.25;
    h += s.w * 0.075 * cos(d * 11.0) * exp(-d * d * 9.0) * exp(-s.z * 0.95) * smoothstep(0.0, 0.12, s.z);
  }
  gl_FragColor = vec4(h, 0.0, 0.0, 1.0);
}`;

const WATER_FRAGMENT = /* glsl */ `
uniform sampler2D uScene, uFoam, uWave, uMirror;
uniform mat4 uViewProjection;
uniform float uMirrorOn;
uniform vec2 uUvScale, uResolution;
uniform vec4 uPool; // pad, length + 2 pad, width + 2 pad, texel
uniform float uTime, uGlow;
varying vec3 vWorld;
${NOISE}
vec2 slope(vec2 p, float dist){
  vec2 s = vec2(0.0);
  float t = uTime;
  s += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 2.1 + t * 1.5) * 0.030;
  s += vec2(-0.55, 0.83) * cos(dot(p, vec2(-0.55, 0.83)) * 3.4 + t * 2.0) * 0.028;
  s += vec2(0.2, -0.98) * cos(dot(p, vec2(0.2, -0.98)) * 5.9 - t * 2.6) * 0.024;
  s += vec2(0.97, -0.24) * cos(dot(p, vec2(0.97, -0.24)) * 9.3 + t * 3.3) * 0.018;
  vec2 q = p * 3.1 + vec2(t * 0.35, -t * 0.28);
  float n = fbm(q);
  // The finest ripples are smaller than a pixel far away, where they only add speckle.
  s += vec2(fbm(q + vec2(0.12, 0.0)) - n, fbm(q + vec2(0.0, 0.12)) - n) * 0.34 * exp(-dist * 0.075);
  return s;
}
vec3 hall(vec3 p, vec3 d, float dist){
  float detail = exp(-dist * 0.09);
  vec3 base = mix(vec3(0.018, 0.07, 0.12), vec3(0.045, 0.085, 0.125), smoothstep(0.0, 0.9, d.y));
  if (d.y < 0.02) return base;
  vec2 c = (p + d * ((13.4 - p.y) / d.y)).xz;
  float fx = abs(mod(c.x + 6.0 + 2.5, 5.0) - 2.5);
  float fz = abs(mod(c.y + 4.0 + 3.5, 7.0) - 3.5);
  float on = smoothstep(0.9, 0.05, fx) * smoothstep(3.0, 1.7, fz) * step(-8.5, c.x) * step(c.x, uPool.y + 9.0) * step(-7.0, c.y) * step(c.y, 36.0);
  // Each bank is a row of LED panels, much brighter than anything else in the hall.
  on *= 1.0 - 0.45 * detail * (1.0 - smoothstep(0.08, 0.2, abs(fract(c.y * 0.9) - 0.5)));
  vec3 light = vec3(3.6, 3.9, 4.2) * on * on * smoothstep(0.02, 0.15, d.y);
  // Trusses cross the ceiling between them.
  base *= 1.0 - 0.55 * smoothstep(0.55, 0.25, abs(mod(c.x, 6.0) - 3.0));
  // Daylight from the tall windows on the long and end walls.
  vec3 inv = 1.0 / max(abs(d), vec3(1e-4));
  float tz = (d.z < 0.0 ? p.z + 15.0 : 41.0 - p.z) * inv.z;
  float tx = (d.x < 0.0 ? p.x + 15.0 : uPool.y + 13.0 - p.x) * inv.x;
  float hit = min(tz, tx);
  vec3 q = p + d * hit;
  float along = tz < tx ? q.x : q.z;
  float pane = smoothstep(-0.3, 1.0, 3.0 - abs(mod(along, 7.0) - 3.5)) * smoothstep(5.0, 7.4, q.y) * smoothstep(12.2, 9.8, q.y);
  return base + light + vec3(0.34, 0.47, 0.60) * pane;
}
/**
 * The hall as it really is, from the mirrored picture. Follows the reflected
 * ray a few metres, finds where its mirror image falls on screen, and leaves
 * anything off the edge or not drawn to the painted hall.
 */
vec3 seenAbove(vec3 p, vec3 d, float dist){
  vec3 painted = hall(p, d, dist);
  if (uMirrorOn < 0.5) return painted;
  d.y = max(d.y, 0.015);
  vec3 q = p + d * (3.0 + dist * 0.35);
  vec4 clip = uViewProjection * vec4(q.x, -q.y, q.z, 1.0);
  if (clip.w <= 0.05) return painted;
  vec2 at = clip.xy / clip.w * 0.5 + 0.5;
  vec2 edge = smoothstep(vec2(0.0), vec2(0.04), at) * smoothstep(vec2(1.0), vec2(0.96), at);
  // The mirrored camera sees left and right swapped.
  vec4 real = texture2D(uMirror, vec2(1.0 - clamp(at.x, 0.002, 0.998), clamp(at.y, 0.002, 0.998)) * uUvScale);
  return mix(painted, real.rgb, edge.x * edge.y * real.a);
}
float waveAt(vec2 p){ return texture2D(uWave, (p + uPool.x) / uPool.yz).r; }
vec2 hash2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
/** Distance to the walls between bubbles: 0 on a wall. */
float lace(vec2 p){
  vec2 i = floor(p), f = fract(p);
  float a = 8.0, b = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = hash2(i + g);
    float d = length(g + 0.5 + 0.42 * sin(uTime * 0.9 + 6.283 * o) - f);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return b - a;
}
float foamAt(vec2 p){ return texture2D(uFoam, (p + uPool.x) / uPool.yz).r; }
void main(){
  vec2 p = vWorld.xz;
  vec3 view = cameraPosition - vWorld;
  float dist = length(view);
  view /= dist;
  float e = 0.05;
  float f = foamAt(p);
  vec2 churn = vec2(foamAt(p + vec2(e, 0.0)) - foamAt(p - vec2(e, 0.0)), foamAt(p + vec2(0.0, e)) - foamAt(p - vec2(0.0, e)));
  float w = 0.05;
  vec2 swell = vec2(waveAt(p + vec2(w, 0.0)) - waveAt(p - vec2(w, 0.0)), waveAt(p + vec2(0.0, w)) - waveAt(p - vec2(0.0, w))) / (2.0 * w);
  vec2 s = slope(p, dist) * (0.8 + 1.8 * f) + swell * 1.15 + churn * 0.22;
  s *= 1.0 / (1.0 + dist * 0.012);
  vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
  vec3 col;
  bool below = cameraPosition.y < 0.0;
  if (below) {
    vec3 dn = -n;
    float c = max(0.0, dot(view, dn));
    // Straight up is a bright window to the hall; shallower angles mirror the pool.
    float window = smoothstep(0.60, 0.74, c);
    vec3 mirror = vec3(0.0, 0.15, 0.32) + vec3(0.05, 0.24, 0.30) * smoothstep(-0.08, 0.22, s.x + s.y);
    col = mix(mirror, vec3(0.45, 0.85, 1.0) + 0.5 * hall(vWorld, refract(-view, dn, 1.33), dist), window);
    float body = smoothstep(0.12, 0.7, f * (0.65 + 0.7 * fbm(p * 7.0)));
    col = mix(col, vec3(0.80, 0.95, 1.0), body * 0.85);
    col = mix(vec3(0.0, 0.13, 0.30), col, exp(-dist * 0.12));
  } else {
    vec2 uv = gl_FragCoord.xy / uResolution;
    vec2 off = s * vec2(0.30) * clamp(2.2 / dist, 0.02, 0.35);
    vec2 at = clamp(uv + off, 0.002, 0.998) * uUvScale;
    col = texture2D(uScene, at).rgb;
    float c = max(0.0, dot(view, n));
    float fresnel = 0.02 + 0.98 * pow(1.0 - c, 5.0);
    // Light passing through the thin top of a wave comes out bright teal.
    float crest = smoothstep(0.012, 0.075, waveAt(p) + 0.12 * length(swell) * step(0.0, waveAt(p)));
    col += vec3(0.015, 0.20, 0.19) * crest * (0.35 + 0.65 * pow(1.0 - c, 2.0)) * (1.0 - smoothstep(0.1, 0.5, f));
    vec3 bounce = reflect(-view, n);
    col = mix(col, seenAbove(vWorld, bounce, dist), clamp(fresnel * 1.15, 0.0, 0.92));
    float glint = pow(max(0.0, dot(bounce, ${SUN})), 700.0);
    col += vec3(2.6, 2.5, 2.3) * glint * (1.0 - smoothstep(0.05, 0.3, f)) * (0.25 + 0.75 * fresnel);
    // Aerated water glows pale green-blue under the foam.
    col = mix(col, vec3(0.24, 0.58, 0.66), smoothstep(0.0, 0.6, f) * 0.5);
    if (f > 0.012) {
      // Fresh foam is a solid mass; as it thins it opens into lace.
      vec2 warp = p + 0.11 * vec2(fbm(p * 5.0), fbm(p * 5.0 + 7.0));
      float web = 1.0 - smoothstep(0.0, 0.34, lace(warp * 6.5));
      float fine = 1.0 - smoothstep(0.02, 0.40, lace(warp * 19.0 + 4.0));
      float grain = fbm(p * 16.0);
      float clump = fbm(p * 5.5 + 3.0);
      float froth = fbm(p * 46.0 + uTime * 0.4);
      float solid = smoothstep(0.30, 0.72, f + (grain - 0.5) * 0.7 + (clump - 0.5) * 0.35);
      float veil = clamp(web * 0.45 + fine * 0.65, 0.0, 1.0) * smoothstep(0.06, 0.45, f + (clump - 0.5) * 0.45);
      float body = clamp(max(solid, veil * 0.7), 0.0, 1.0);
      // Heaped froth: lit on the side facing the lamps, grey in its own hollows.
      float lit = 0.66 + 0.42 * clamp(0.5 + (churn.x * 0.4 + churn.y) * 1.3, 0.0, 1.0) + 0.26 * (froth - 0.4);
      vec3 white = mix(vec3(0.56, 0.74, 0.81), vec3(0.93, 0.97, 0.99), smoothstep(0.2, 0.75, grain * 0.6 + f * 0.6)) * lit;
      col = mix(col, white, body * 0.95);
    }
  }
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface HeadPoint {
  /** Screen position in 0..1 of the picture, or null when out of frame. */
  x: number;
  y: number;
  scale: number;
  visible: boolean;
}

/** The 3D race: one WebGL canvas that every view and export draws from. */
export class RaceStage {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 160);
  private uniforms = { uTime: { value: 0 }, uPoolLength: { value: 25 }, uCrowd: { value: new THREE.Vector4() } };
  private scoreboard = new Scoreboard();
  private refraction: THREE.WebGLRenderTarget | null = null;
  /** The hall seen from below the surface, at half size, for the water to reflect. */
  private mirror: THREE.WebGLRenderTarget | null = null;
  private mirrorCamera = new THREE.PerspectiveCamera();
  private smoother = new EdgeSmoother();
  private above = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.01);
  private foamTarget: THREE.WebGLRenderTarget | null = null;
  private foamScene = new THREE.Scene();
  private flat = new THREE.Camera();
  private foam: Sprites;
  private drops: Sprites;
  private mist: Sprites;
  private waveScene = new THREE.Scene();
  private waveUniforms: Record<string, { value: unknown }>;
  private waveTarget = new THREE.WebGLRenderTarget(640, 640, { type: THREE.HalfFloatType, depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
  private dropUniforms = { uClip: { value: 0 }, uPixel: { value: 0.001 } };
  private water: THREE.Mesh;
  private waterUniforms: Record<string, { value: unknown }>;
  private venues = new Map<string, THREE.Group>();
  private rigs: { real: SwimmerRig[]; ghost: SwimmerRig[] } = { real: [], ghost: [] };
  private cuts: THREE.Mesh[] = [];
  private flash: THREE.Mesh;
  private light: THREE.DirectionalLight;
  private clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0.06);
  private poolKey = "";
  private bloom = new Bloom();

  constructor() {
    this.canvas = document.createElement("canvas");
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: "high-performance",
      // Keep the finished frame readable: Safari and faster-than-real-time
      // exports can otherwise copy a blank or stale picture with drawImage.
      preserveDrawingBuffer: true,
    });
    this.canvas.addEventListener("webglcontextlost", (event) => event.preventDefault());
    const r = this.renderer;
    r.setPixelRatio(1);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.0;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.autoClear = true;

    this.scene.environment = hallEnvironment(r);
    this.scene.environmentIntensity = 0.55;
    this.scene.background = new THREE.Color("#050b18");
    this.scene.add(new THREE.HemisphereLight("#d8f1ff", "#3a7f9c", 0.7));
    this.light = new THREE.DirectionalLight("#fff6e8", 2.1);
    this.light.castShadow = true;
    this.light.shadow.mapSize.set(2048, 2048);
    this.light.shadow.bias = -0.0006;
    this.light.shadow.normalBias = 0.02;
    this.scene.add(this.light, this.light.target);

    this.foam = new Sprites(
      6000,
      new THREE.ShaderMaterial({
        uniforms: { uSpan: { value: new THREE.Vector3(PAD, 27, 27) } },
        vertexShader: `${SPRITE_VERTEX_HEAD}
          uniform vec3 uSpan;
          void main(){
            vUv = uv; vAlpha = iLook.x; vAt = iPlace.xyz;
            float a = fract(sin(dot(iPlace.xz, vec2(12.9, 78.2))) * 43758.5) * 0.7 - 0.35;
            vec2 q = position.xy * vec2(iLook.y, 1.0) * iPlace.w;
            q = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
            vec2 at = (iPlace.xz + q + uSpan.x) / uSpan.yz;
            gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
          }`,
        fragmentShader: `varying vec2 vUv; varying float vAlpha; varying vec3 vAt;
          void main(){
            float d = length(vUv - 0.5) * 2.0;
            float a = vAlpha * pow(max(0.0, 1.0 - d), 1.35);
            gl_FragColor = vec4(vec3(a), 1.0);
          }`,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcColorFactor,
        toneMapped: false,
      })
    );
    this.foamScene.add(this.foam.mesh);

    this.drops = new Sprites(
      30000,
      new THREE.ShaderMaterial({
        uniforms: this.dropUniforms,
        vertexShader: `${SPRITE_VERTEX_HEAD}
          uniform float uPixel;
          void main(){
            vUv = uv; vAt = iPlace.xyz;
            vec4 mv = viewMatrix * vec4(iPlace.xyz, 1.0);
            float least = -mv.z * uPixel * 1.6;
            float size = max(iPlace.w, least);
            vAlpha = iLook.x * min(1.0, pow(iPlace.w / least, 1.3));
            // Streak along the path, as a camera shutter would see it.
            vec2 go = (viewMatrix * vec4(iMove, 0.0)).xy;
            float speed = length(go);
            vec2 along = speed > 0.05 ? go / speed : vec2(0.0, 1.0);
            float streak = min(speed * 0.014, size * 5.0);
            vAlpha *= size / (size + streak * 0.55);
            mv.xy += along * position.y * (size + streak) + vec2(along.y, -along.x) * position.x * size;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `varying vec2 vUv; varying float vAlpha; varying vec3 vAt;
          uniform float uClip;
          void main(){
            // 1 keeps what is under the surface, 2 what is above it.
            if ((uClip == 1.0 && vAt.y > 0.0) || (uClip == 2.0 && vAt.y < 0.0)) discard;
            vec2 q = (vUv - 0.5) * 2.0;
            float d = length(q);
            if (d > 1.0) discard;
            bool bubble = vAt.y < 0.0;
            float a = bubble ? mix(0.25, 1.0, smoothstep(0.55, 0.9, d)) * smoothstep(1.0, 0.92, d) + smoothstep(0.3, 0.0, length(q - vec2(-0.3, 0.35))) : smoothstep(1.0, 0.35, d);
            vec3 col = bubble ? vec3(0.62, 0.9, 1.0) : mix(vec3(0.66, 0.80, 0.87), vec3(1.1), smoothstep(-0.7, 0.5, d < 0.6 ? 0.6 - d : -0.3));
            gl_FragColor = vec4(col, a * vAlpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
      })
    );
    this.drops.mesh.renderOrder = 5;
    this.scene.add(this.drops.mesh);

    this.mist = new Sprites(
      2400,
      new THREE.ShaderMaterial({
        uniforms: this.dropUniforms,
        vertexShader: `${SPRITE_VERTEX_HEAD}
          varying float vSeed;
          void main(){
            vUv = uv; vAt = iPlace.xyz; vAlpha = iLook.x; vSeed = iLook.y;
            vec4 mv = viewMatrix * vec4(iPlace.xyz, 1.0);
            mv.xy += position.xy * iPlace.w;
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `varying vec2 vUv; varying float vAlpha; varying vec3 vAt; varying float vSeed;
          uniform float uClip;
          ${NOISE}
          void main(){
            if (uClip == 1.0) discard;
            vec2 q = (vUv - 0.5) * 2.0;
            float n = fbm(vUv * 5.5 + vSeed * 3.1);
            float a = smoothstep(1.0, 0.1, length(q)) * smoothstep(0.40, 0.80, n + 0.22 * (1.0 - length(q)));
            gl_FragColor = vec4(mix(vec3(0.66, 0.80, 0.87), vec3(1.0), smoothstep(0.4, 0.75, n)), a * vAlpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        transparent: true,
        depthWrite: false,
      })
    );
    this.mist.mesh.renderOrder = 5;
    this.scene.add(this.mist.mesh);

    this.waveUniforms = {
      uTime: this.uniforms.uTime,
      uSpan: { value: new THREE.Vector3(PAD, 27, 27) },
      uSwim: { value: Array.from({ length: MOVERS }, () => new THREE.Vector4()) },
      uRing: { value: Array.from({ length: MOVERS }, () => new THREE.Vector4()) },
      uCount: { value: new THREE.Vector2() },
    };
    const waveQuad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.waveUniforms,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: WAVE_FRAGMENT,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      })
    );
    waveQuad.frustumCulled = false;
    this.waveScene.add(waveQuad);

    this.waterUniforms = {
      uWave: { value: null },
      uTime: this.uniforms.uTime,
      uScene: { value: null },
      uMirror: { value: null },
      uMirrorOn: { value: 0 },
      uViewProjection: { value: new THREE.Matrix4() },
      uFoam: { value: null },
      uUvScale: { value: new THREE.Vector2(1, 1) },
      uResolution: { value: new THREE.Vector2(1, 1) },
      uPool: { value: new THREE.Vector4() },
      uGlow: { value: 1 },
    };
    const surface = new THREE.PlaneGeometry(1, 1, 220, 220);
    surface.rotateX(-Math.PI / 2);
    this.water = new THREE.Mesh(
      surface,
      new THREE.ShaderMaterial({
        uniforms: this.waterUniforms,
        side: THREE.DoubleSide,
        vertexShader: `uniform sampler2D uWave; uniform vec4 uPool; varying vec3 vWorld; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); w.y += texture2D(uWave, (w.xz + uPool.x) / uPool.yz).r; vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
        fragmentShader: WATER_FRAGMENT,
      })
    );
    this.scene.add(this.water);
    this.flash = this.buildFlash();
    this.scene.add(this.scoreboard.group);
  }

  /** The browser took the graphics context away (checked live, not by event). */
  get lost(): boolean {
    return this.renderer.getContext().isContextLost();
  }

  /**
   * Give back the memory a large picture needed. The canvas only ever grows
   * while drawing, so without this a phone stays at the size of its biggest
   * export; the next frame grows it to just what that view needs.
   */
  trim(): void {
    this.refraction?.dispose();
    this.refraction = null;
    this.mirror?.dispose();
    this.mirror = null;
    this.waterUniforms.uMirror!.value = null;
    this.bloom.dispose();
    this.smoother.dispose();
    this.waterUniforms.uScene!.value = null;
    this.renderer.setSize(2, 2, false);
  }

  private setPool(L: number, course: Course): void {
    const key = `${L}-${course}`;
    if (key === this.poolKey) return;
    this.poolKey = key;
    this.uniforms.uPoolLength.value = L;
    this.venues.forEach((g) => (g.visible = false));
    let venue = this.venues.get(key);
    if (!venue) {
      venue = buildVenue(L, course, this.uniforms);
      this.venues.set(key, venue);
      this.scene.add(venue);
    }
    venue.visible = true;
    this.scoreboard.place(L);
    this.water.scale.set(L, 1, POOL_W + EDGE * 2);
    this.water.position.set(L / 2, 0, POOL_W / 2);
    const w = L + PAD * 2;
    const h = POOL_W + PAD * 2;
    this.foamTarget?.dispose();
    this.foamTarget = new THREE.WebGLRenderTarget(Math.round(w * 56), Math.round(h * 56), { depthBuffer: false, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter });
    (this.foam.mesh.material as THREE.ShaderMaterial).uniforms.uSpan!.value.set(PAD, w, h);
    (this.waterUniforms.uPool!.value as THREE.Vector4).set(PAD, w, h, 0);
    this.waterUniforms.uFoam!.value = this.foamTarget.texture;
    this.waterUniforms.uWave!.value = this.waveTarget.texture;
    (this.waveUniforms.uSpan!.value as THREE.Vector3).set(PAD, w, h);
    this.light.position.set(L / 2 + 5, 18, POOL_W / 2 + 7.2);
    this.light.target.position.set(L / 2, -1, POOL_W / 2);
    const cam = this.light.shadow.camera;
    cam.left = -L / 2 - 2;
    cam.right = L / 2 + 2;
    cam.top = POOL_W / 2 + 2;
    cam.bottom = -POOL_W / 2 - 2;
    cam.near = 4;
    cam.far = 34;
    cam.updateProjectionMatrix();
  }

  private buildFlash(): THREE.Mesh {
    const plane = new THREE.PlaneGeometry(1.5, POOL_W);
    plane.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(
      plane,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        // Over the wall and the coping, not cut off by them.
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -400,
        uniforms: { uAge: { value: 0 }, uLane: { value: 0.5 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec2 vUv; uniform float uAge, uLane;
          void main(){
            float d = abs(vUv.x - 0.5) * 2.0;
            // The plane's far edge is lane 1, so flip to count lanes from there.
            float along = abs((1.0 - vUv.y) - uLane);
            float reach = uAge * 4.5 + 0.03;
            float lit = smoothstep(reach, reach - 0.05, along);
            float tip = lit * smoothstep(reach - 0.14, reach, along);
            float fade = smoothstep(0.0, 0.03, uAge) * pow(max(0.0, 1.0 - uAge / ${FLASH_SECONDS}), 1.6);
            float core = smoothstep(0.09, 0.04, d);
            float glow = pow(1.0 - d, 3.0) * 0.55;
            vec3 col = mix(vec3(0.10, 0.95, 0.62), vec3(1.0), core * 0.75) * (1.0 + 2.6 * core + 1.5 * tip);
            gl_FragColor = vec4(col, max(core, glow) * lit * fade);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })
    );
    mesh.renderOrder = 4;
    mesh.visible = false;
    this.scene.add(mesh);
    return mesh;
  }

  private rig(kind: "real" | "ghost", index: number): SwimmerRig {
    const list = this.rigs[kind];
    while (list.length <= index) {
      const rig = new SwimmerRig(this.uniforms, kind === "ghost");
      list.push(rig);
      this.scene.add(rig.root);
    }
    return list[index]!;
  }

  /** Light racing out along the wall from the lane that touched first. */
  private setFlash(flash: SceneInput["flash"], L: number, underwater: boolean): void {
    this.flash.visible = flash != null;
    if (!flash) return;
    const { uAge, uLane } = (this.flash.material as THREE.ShaderMaterial).uniforms;
    uAge!.value = flash.since;
    uLane!.value = laneCenter(flash.laneIndex) / POOL_W;
    this.flash.position.set(flash.end === 1 ? L - 0.16 : 0.16, underwater ? -0.04 : 0.05, POOL_W / 2);
  }

  private setCuts(cuts: CutLine[], L: number): void {
    while (this.cuts.length < cuts.length) {
      const plane = new THREE.PlaneGeometry(1, POOL_W);
      plane.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(
        plane,
        new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
          fragmentShader: `varying vec2 vUv; void main(){
            float d = abs(vUv.x - 0.5) * 2.0;
            float core = smoothstep(0.16, 0.10, d);
            gl_FragColor = vec4(vec3(1.0, 0.78, 0.05) * (0.9 + core), max(core, 0.45 * pow(1.0 - d, 2.0)));
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
        })
      );
      mesh.renderOrder = 3;
      this.cuts.push(mesh);
      this.scene.add(mesh);
    }
    this.cuts.forEach((mesh, i) => {
      const cut = cuts[i];
      mesh.visible = cut != null;
      if (cut) mesh.position.set(cut.fraction * L, 0.04, POOL_W / 2);
    });
  }

  /**
   * Draw the hall from the camera's mirror image below the surface. Half size
   * is plenty: ripples break it up. The water itself, the glowing pace lines
   * and anything under the surface stay out of it.
   */
  private drawMirror(shot: Shot, fullW: number, fullH: number, width: number, height: number): void {
    const r = this.renderer;
    const w = Math.ceil(fullW / 2);
    const h = Math.ceil(fullH / 2);
    if (!this.mirror || this.mirror.width !== w || this.mirror.height !== h) {
      this.mirror?.dispose();
      this.mirror = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    }
    this.mirror.viewport.set(0, 0, width / 2, height / 2);
    this.mirror.scissor.set(0, 0, width / 2, height / 2);
    this.mirror.scissorTest = true;
    const cam = this.mirrorCamera;
    const [ux, uy, uz] = shot.up ?? [0, 1, 0];
    cam.position.set(shot.position[0], -shot.position[1], shot.position[2]);
    cam.up.set(ux, -uy, uz);
    cam.lookAt(shot.target[0], -shot.target[1], shot.target[2]);
    cam.projectionMatrix.copy(this.camera.projectionMatrix);
    cam.projectionMatrixInverse.copy(this.camera.projectionMatrixInverse);
    cam.updateMatrixWorld(true);
    (this.waterUniforms.uViewProjection!.value as THREE.Matrix4).multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);

    const cuts = this.cuts.map((c) => c.visible);
    const flash = this.flash.visible;
    const background = this.scene.background;
    this.water.visible = false;
    this.cuts.forEach((c) => (c.visible = false));
    this.flash.visible = false;
    this.scene.background = null;
    this.dropUniforms.uClip.value = 2;
    r.clippingPlanes = [this.above];
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.mirror);
    r.render(this.scene, cam);
    r.setClearColor(0x000000, 1);
    r.clippingPlanes = [];
    this.dropUniforms.uClip.value = 0;
    this.scene.background = background;
    this.cuts.forEach((c, i) => (c.visible = cuts[i]!));
    this.flash.visible = flash;
    this.water.visible = true;
    this.waterUniforms.uMirror!.value = this.mirror.texture;
  }

  /**
   * Draw one instant into the top-left `width`×`height` pixels of the canvas.
   * Returns where each swimmer's name tag belongs.
   */
  render(input: SceneInput, shot: Shot, width: number, height: number, quality: Quality = "standard", mirror = quality === "cinematic"): { tags: HeadPoint[]; cuts: HeadPoint[] } {
    const r = this.renderer;
    const L = input.poolLength;
    this.setPool(L, input.course);
    if (this.canvas.width < width || this.canvas.height < height)
      r.setSize(Math.max(this.canvas.width, width), Math.max(this.canvas.height, height), false);
    const fullW = this.canvas.width;
    const fullH = this.canvas.height;

    const cam = this.camera;
    cam.fov = shot.fov;
    cam.aspect = width / height;
    cam.position.set(...shot.position);
    cam.up.set(...(shot.up ?? [0, 1, 0]));
    cam.lookAt(...shot.target);
    cam.updateProjectionMatrix();
    if (shot.lift) {
      cam.projectionMatrix.elements[9]! -= shot.lift;
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
    cam.updateMatrixWorld(true);
    const underwater = shot.position[1] < 0;
    // Flags hanging between the camera and the race fade out of the way.
    for (const flags of this.venues.get(this.poolKey)!.children) {
      if (flags.name !== "flags") continue;
      const x = flags.userData.x as number;
      const between = (shot.position[0] - x) * (shot.target[0] - x) < 0;
      const show = between ? 1 - Math.min(1, Math.abs(shot.target[0] - x) / 1.2) : 1;
      flags.visible = show > 0.02;
      ((flags as THREE.Mesh).material as THREE.Material).opacity = show;
    }

    // Water keeps moving in slow motion at the race's pace, not the wall clock's.
    this.uniforms.uTime.value = input.waterTime;
    const mood = input.crowd ?? { time: input.waterTime, excitement: 0.3, lift: 0 };
    const share = standingShare(mood);
    this.uniforms.uCrowd.value.set(mood.time, mood.excitement, mood.lift, share);
    seatCrowd(this.venues.get(this.poolKey)!, share);
    this.scoreboard.update(input.board, cam);

    /* ---- Swimmers and their whitewater ---- */
    this.foam.count = 0;
    this.drops.count = 0;
    this.mist.count = 0;
    const swim = this.waveUniforms.uSwim!.value as THREE.Vector4[];
    const rings = this.waveUniforms.uRing!.value as THREE.Vector4[];
    let movers = 0;
    let ringCount = 0;
    const sink: EffectSink = {
      foam: (x, z, size, alpha, stretch = 1) => this.foam.add(x, 0, z, size, alpha, stretch),
      drop: (x, y, z, size, alpha, vx, vy, vz) => this.drops.add(x, y, z, size, alpha, 1, vx, vy, vz),
      mist: (x, y, z, size, alpha, seed) => this.mist.add(x, y, z, size, alpha, seed),
      ring: (x, z, age, strength) => {
        if (ringCount < MOVERS) rings[ringCount++]!.set(x, z, age, strength);
      },
    };
    const shared = new Set(input.swimmers.filter((s) => s.ghost).map((s) => s.laneIndex));
    const realLanes = new Set(input.swimmers.filter((s) => !s.ghost).map((s) => s.laneIndex));
    let real = 0;
    let ghost = 0;
    const tags: HeadPoint[] = [];
    const point = new THREE.Vector3();
    const project = (x: number, y: number, z: number): HeadPoint => {
      point.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
      const depth = -point.z;
      point.applyMatrix4(cam.projectionMatrix);
      return {
        x: point.x / 2 + 0.5,
        y: 0.5 - point.y / 2,
        scale: 1 / Math.max(0.1, depth * Math.tan((cam.fov * Math.PI) / 360) * 2),
        visible: depth > 0.3 && Math.abs(point.x) < 1.1 && Math.abs(point.y) < 1.1,
      };
    };
    for (const s of input.swimmers) {
      const both = shared.has(s.laneIndex) && realLanes.has(s.laneIndex);
      const z = laneCenter(s.laneIndex) + (both ? (s.ghost ? 0.56 : -0.4) : 0);
      const pose = bodyPose(s, L, { ready: input.ready, place: input.places?.get(s.laneIndex) });
      const rig = s.ghost ? this.rig("ghost", ghost++) : this.rig("real", real++);
      rig.root.visible = true;
      rig.setLook(s.color, skinTone(s.look ?? s.laneIndex));
      rig.apply(pose, z);
      if (!s.ghost) {
        swimmerEffects(s, L, z, pose.x, sink);
        waterContact(rig, pose, s.laneIndex, s.progress.elapsed, Math.max(0, s.progress.elapsed - s.finalTime), sink);
        if (movers < MOVERS && pose.stroking > 0.02 && !s.progress.finished)
          swim[movers++]!.set(pose.x + pose.heading * HEAD_X, z, pose.heading, pose.stroking);
      }
      rig.head(point);
      const reach = Math.cos(pose.pitch) * Math.cos(pose.yaw);
      // A ghost sharing a lane gets its tag a step higher, so both can be read.
      const above = (underwater ? 0.2 : 0.62) + (both && s.ghost ? 0.5 : 0);
      tags.push(project(pose.x + reach * HEAD_X * 0.6, Math.max(0.1, point.y) + above, z));
    }
    this.rigs.real.forEach((rig, i) => (rig.root.visible = i < real));
    this.rigs.ghost.forEach((rig, i) => (rig.root.visible = i < ghost));
    this.foam.flush();
    this.drops.flush();
    this.mist.flush();
    (this.waveUniforms.uCount!.value as THREE.Vector2).set(movers, ringCount);
    this.setCuts(input.cuts, L);
    this.setFlash(input.flash, L, underwater);

    // Before any pass draws spray, or that pass would use the last frame's camera.
    this.dropUniforms.uPixel.value = (2 * Math.tan((cam.fov * Math.PI) / 360)) / height;

    /* ---- Foam map ---- */
    r.setRenderTarget(this.foamTarget);
    r.setClearColor(0x000000, 1);
    r.clear();
    r.render(this.foamScene, this.flat);

    r.setRenderTarget(this.waveTarget);
    r.render(this.waveScene, this.flat);

    /* ---- What's under the surface, for the water to bend ---- */
    if (!underwater) {
      // Ripples blur it anyway; the pixels saved on Standard pay for its edge smoothing.
      const share = quality === "cinematic" ? 1 : 0.75;
      const bentW = Math.ceil(fullW * share);
      const bentH = Math.ceil(fullH * share);
      if (!this.refraction || this.refraction.width !== bentW || this.refraction.height !== bentH) {
        this.refraction?.dispose();
        this.refraction = new THREE.WebGLRenderTarget(bentW, bentH, { type: THREE.HalfFloatType, samples: 2 });
      }
      this.refraction.viewport.set(0, 0, width * share, height * share);
      this.refraction.scissor.set(0, 0, width * share, height * share);
      this.water.visible = false;
      const people = this.venues.get(this.poolKey)!.children.filter((c) => c.name === "people");
      people.forEach((c) => (c.visible = false));
      this.cuts.forEach((c) => (c.userData.on = c.visible));
      this.cuts.forEach((c) => (c.visible = false));
      this.flash.visible = false;
      this.dropUniforms.uClip.value = 1;
      r.clippingPlanes = [this.clip];
      r.setRenderTarget(this.refraction);
      r.render(this.scene, cam);
      r.clippingPlanes = [];
      this.dropUniforms.uClip.value = 0;
      this.water.visible = true;
      people.forEach((c) => (c.visible = true));
      this.cuts.forEach((c) => (c.visible = c.userData.on as boolean));
      this.flash.visible = input.flash != null;
      this.waterUniforms.uScene!.value = this.refraction.texture;
      r.shadowMap.autoUpdate = false;
    }
    this.waterUniforms.uMirrorOn!.value = !underwater && mirror ? 1 : 0;
    if (this.waterUniforms.uMirrorOn!.value) this.drawMirror(shot, fullW, fullH, width, height);
    (this.waterUniforms.uUvScale!.value as THREE.Vector2).set(width / fullW, height / fullH);
    (this.waterUniforms.uResolution!.value as THREE.Vector2).set(width, height);

    if (quality === "cinematic") {
      const blur = shot.focus ? shot.blur ?? 0 : 0;
      const distance = shot.focus ? Math.max(0.5, -point.set(...shot.focus).applyMatrix4(cam.matrixWorldInverse).z) : 1;
      r.setRenderTarget(this.bloom.target(fullW, fullH, width, height, blur > 0.05));
      r.render(this.scene, cam);
      this.bloom.present(r, width, height, { distance, blur: blur > 0.05 ? blur : 0, near: cam.near, far: cam.far });
    } else {
      r.setRenderTarget(null);
      r.setViewport(0, 0, width, height);
      r.setScissor(0, 0, width, height);
      r.setScissorTest(true);
      r.render(this.scene, cam);
      // Underwater is soft already, and has no refraction pass to save on.
      if (!underwater) this.smoother.apply(r, width, height);
      r.setScissorTest(false);
    }
    r.shadowMap.autoUpdate = true;
    // Label the pace line beside the swimmers, not on top of one.
    const zs = input.swimmers.map((s) => laneCenter(s.laneIndex));
    const cutTag = (x: number): HeadPoint => {
      if (underwater) return { x: 0, y: 0, scale: 0, visible: false };
      const near = project(x, 0.05, Math.min(POOL_W, Math.max(...zs, 0) + 2));
      return near.visible && near.y < 0.95 ? near : project(x, 0.05, Math.max(0, Math.min(...zs, POOL_W) - 1.6));
    };
    return { tags, cuts: input.cuts.map((c) => cutTag(c.fraction * L)) };
  }
}
