import * as THREE from "three";

/** Direction of the main light, matching the directional light on the stage. */
export const SUN = "normalize(vec3(0.24, 0.90, 0.36))";

/** Values shared by every material in the pool. */
export interface PoolUniforms {
  uTime: { value: number };
  uPoolLength: { value: number };
  /** The crowd: seconds, excitement, lift, share on their feet. */
  uCrowd: { value: THREE.Vector4 };
}

export const NOISE = /* glsl */ `
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1,0)), f.x), mix(hash21(i + vec2(0,1)), hash21(i + vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
`;

/** Light focused through ripples onto anything below the surface. */
const UNDERWATER = /* glsl */ `
uniform float uTime;
uniform float uPoolLength;
float caustic(vec2 p){
  const float TAU = 6.28318530718;
  float t = uTime * 0.55 + 23.0;
  vec2 q = mod(p * 2.3, TAU) - 250.0, i = q;
  float c = 1.0;
  for (int n = 0; n < 4; n++){
    float s = t * (1.0 - 3.5 / float(n + 1));
    i = q + vec2(cos(s - i.x) + sin(s + i.y), sin(s - i.y) + cos(s + i.x));
    c += 1.0 / length(vec2(q.x / (sin(i.x + s) / 0.005), q.y / (cos(i.y + s) / 0.005)));
  }
  c = 1.17 - pow(c / 4.0, 1.4);
  return clamp(pow(abs(c), 8.0), 0.0, 1.3);
}
vec3 throughWater(vec3 col, vec3 wp, vec3 n){
  if (wp.y > 0.015 || wp.x < -0.02 || wp.x > uPoolLength + 0.02) return col;
  float depth = max(0.0, -wp.y);
  float sun = caustic(wp.xz + wp.y * 0.25) * smoothstep(0.02, 0.5, depth) * (0.35 + 0.65 * max(n.y, 0.0));
  col *= 0.80 + sun * 1.05;
  vec3 toCam = cameraPosition - wp;
  float path = cameraPosition.y > 0.0 ? depth * length(toCam) / max(0.2, toCam.y + depth) : length(toCam);
  path = min(path, 24.0);
  col *= exp(-path * vec3(0.46, 0.098, 0.040));
  vec3 glow = cameraPosition.y > 0.0 ? vec3(0.0, 0.125, 0.26) : vec3(0.0, 0.13, 0.26);
  return col + glow * (1.0 - exp(-path * 0.15));
}
`;

/**
 * Add world position, underwater tint, and caustics to a standard material,
 * plus an optional surface colour written in GLSL (sets `diffuseColor`).
 */
export function poolMaterial(
  material: THREE.MeshStandardMaterial,
  uniforms: PoolUniforms,
  extra: { key: string; header?: string; color?: string; finish?: string; uniforms?: Record<string, { value: unknown }>; vertex?: string; vertexHeader?: string; rough?: string; normal?: string; coat?: string } = { key: "plain" }
): THREE.MeshStandardMaterial {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, extra.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld; varying vec3 vRest; uniform float uTime;\n${extra.vertexHeader ?? ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvRest = position;\n${extra.vertex ?? ""}`)
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 wPos = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          wPos = instanceMatrix * wPos;
        #endif
        vWorld = (modelMatrix * wPos).xyz;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWorld; varying vec3 vRest;\n${NOISE}\n${UNDERWATER}\n${extra.header ?? ""}`)
      .replace("#include <color_fragment>", `#include <color_fragment>\n${extra.color ?? ""}`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\n${extra.rough ?? ""}`)
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>\n${extra.coat ?? ""}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${extra.normal ?? ""}`)
      .replace(
        "#include <opaque_fragment>",
        `vec3 wNormal = inverseTransformDirection(normal, viewMatrix);
        ${extra.finish ?? ""}
        outgoingLight = throughWater(outgoingLight, vWorld, wNormal);
        #include <opaque_fragment>`
      );
  };
  material.customProgramCacheKey = () => `pool-${extra.key}`;
  return material;
}
