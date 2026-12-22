import * as THREE from "three";

const VERTEX = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * The Cinematic finish: the race is drawn into a high-range picture, the
 * brightest highlights spread into a soft glow at low resolution, and both
 * are tone mapped together. Close shots also throw what is far from the
 * followed swimmer softly out of focus, and the colors get a mild film grade.
 * Sharpness comes from the full-size picture, so
 * exports stay crisp.
 */
export class Bloom {
  private hdr: THREE.WebGLRenderTarget | null = null;
  private small: THREE.WebGLRenderTarget[] = [];
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private quad: THREE.Mesh;
  private bright: THREE.ShaderMaterial;
  private blur: THREE.ShaderMaterial;
  private finish: THREE.ShaderMaterial;

  constructor() {
    const pass = (fragmentShader: string, uniforms: Record<string, { value: unknown }>, toneMapped = false) =>
      new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped });
    this.bright = pass(
      `varying vec2 vUv; uniform sampler2D uFrom; uniform vec2 uScale, uTexel;
      vec3 pick(vec2 o){
        vec3 c = min(texture2D(uFrom, min(vUv * uScale + o * uTexel, uScale - uTexel)).rgb, vec3(7.0));
        float l = max(c.r, max(c.g, c.b));
        // Averaging by brightness keeps single sparkling pixels from flickering.
        return c * smoothstep(1.15, 2.6, l) / (1.0 + l * 0.35);
      }
      void main(){ gl_FragColor = vec4((pick(vec2(-1.0)) + pick(vec2(1.0, -1.0)) + pick(vec2(-1.0, 1.0)) + pick(vec2(1.0))) * 0.25, 1.0); }`,
      { uFrom: { value: null }, uScale: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() } }
    );
    this.blur = pass(
      `varying vec2 vUv; uniform sampler2D uFrom; uniform vec2 uStep;
      void main(){
        vec3 c = texture2D(uFrom, vUv).rgb * 0.227;
        c += (texture2D(uFrom, vUv + uStep * 1.385).rgb + texture2D(uFrom, vUv - uStep * 1.385).rgb) * 0.316;
        c += (texture2D(uFrom, vUv + uStep * 3.231).rgb + texture2D(uFrom, vUv - uStep * 3.231).rgb) * 0.0703;
        gl_FragColor = vec4(c, 1.0);
      }`,
      { uFrom: { value: null }, uStep: { value: new THREE.Vector2() } }
    );
    this.finish = pass(
      `varying vec2 vUv; uniform sampler2D uFrom, uNear, uFar, uDepth; uniform vec2 uScale, uTexel, uRange;
      uniform float uFocus, uBlur;
      float distanceAt(vec2 at){
        float z = texture2D(uDepth, at).r * 2.0 - 1.0;
        return 2.0 * uRange.x * uRange.y / (uRange.y + uRange.x - z * (uRange.y - uRange.x));
      }
      /** Blur radius in pixels: none around the swimmer, more the farther from them. */
      float softness(float far){ return uBlur * clamp((abs(1.0 - uFocus / far) - 0.2) * 1.5, 0.0, 1.0); }
      vec3 lens(vec2 at){
        vec3 c = texture2D(uFrom, at).rgb;
        if (uBlur < 0.5) return c;
        float here = distanceAt(at), r = softness(here);
        if (r < 0.5) return c;
        vec3 sum = min(c, vec3(6.0));
        float total = 1.0;
        for (int i = 1; i <= 18; i++) {
          float k = float(i);
          vec2 o = vec2(cos(k * 2.39996), sin(k * 2.39996)) * sqrt(k / 18.0) * r;
          vec2 q = clamp(at + o * uTexel, uTexel, uScale - uTexel);
          float d = distanceAt(q);
          // Something sharp in front must not smear into what's behind it.
          float w = d > here - 0.3 ? 1.0 : clamp(softness(d) - length(o) + 1.0, 0.0, 1.0);
          sum += min(texture2D(uFrom, q).rgb, vec3(6.0)) * w;
          total += w;
        }
        return sum / total;
      }
      /** Slight contrast, 8% more color, cool shadows and warm highlights. */
      vec3 grade(vec3 c){
        c = clamp(c, 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.14);
        float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c = mix(vec3(l), c, 1.08);
        c += vec3(-0.010, 0.0, 0.014) * (1.0 - smoothstep(0.0, 0.5, l)) * smoothstep(0.0, 0.08, l);
        return c + vec3(0.016, 0.006, -0.014) * smoothstep(0.5, 0.95, l);
      }
      void main(){
        vec3 c = lens(vUv * uScale);
        c += texture2D(uNear, vUv).rgb * 0.16 + texture2D(uFar, vUv).rgb * 0.20;
        vec2 q = vUv - 0.5;
        c *= 1.0 - 0.32 * smoothstep(0.18, 0.62, dot(q, q));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb = grade(gl_FragColor.rgb);
      }`,
      {
        uFrom: { value: null }, uNear: { value: null }, uFar: { value: null }, uDepth: { value: null },
        uScale: { value: new THREE.Vector2(1, 1) }, uTexel: { value: new THREE.Vector2() }, uRange: { value: new THREE.Vector2(0.1, 100) },
        uFocus: { value: 1 }, uBlur: { value: 0 },
      },
      true
    );
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bright);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Where the race should be drawn: at least this big, with this corner in use. */
  target(fullW: number, fullH: number, width: number, height: number, focused: boolean): THREE.WebGLRenderTarget {
    if (!this.hdr || this.hdr.width !== fullW || this.hdr.height !== fullH) {
      this.hdr?.depthTexture?.dispose();
      this.hdr?.dispose();
      this.hdr = new THREE.WebGLRenderTarget(fullW, fullH, { type: THREE.HalfFloatType, samples: 4, depthTexture: new THREE.DepthTexture(fullW, fullH) });
    }
    this.hdr.viewport.set(0, 0, width, height);
    this.hdr.scissor.set(0, 0, width, height);
    this.hdr.scissorTest = true;
    // Distances are only needed when something goes out of focus.
    this.hdr.resolveDepthBuffer = focused;
    return this.hdr;
  }

  private pass(r: THREE.WebGLRenderer, material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    r.setRenderTarget(to);
    r.render(this.scene, this.camera);
  }

  /** Finish the picture into the bottom-left of the visible canvas. */
  present(r: THREE.WebGLRenderer, width: number, height: number, focus: { distance: number; blur: number; near: number; far: number }): void {
    const hdr = this.hdr!;
    // Near glow, near scratch, far glow, far scratch.
    [4, 4, 12, 12].forEach((divide, i) => {
      const w = Math.max(2, Math.round(width / divide));
      const h = Math.max(2, Math.round(height / divide));
      this.small[i] ??= new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false });
      if (this.small[i]!.width !== w || this.small[i]!.height !== h) this.small[i]!.setSize(w, h);
    });
    const [near, nearB, far, farB] = this.small as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget, THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
    const scale = [width / hdr.width, height / hdr.height] as const;
    const u = this.bright.uniforms;
    u.uFrom!.value = hdr.texture;
    u.uScale!.value.set(...scale);
    u.uTexel!.value.set(1 / hdr.width, 1 / hdr.height);
    this.pass(r, this.bright, near);
    const spread = (from: THREE.WebGLRenderTarget, x: number, y: number, to: THREE.WebGLRenderTarget) => {
      this.blur.uniforms.uFrom!.value = from.texture;
      this.blur.uniforms.uStep!.value.set(x / from.width, y / from.height);
      this.pass(r, this.blur, to);
    };
    spread(near, 1, 0, nearB);
    spread(nearB, 0, 1, near);
    spread(near, 1, 0, farB);
    spread(farB, 0, 1, far);
    spread(far, 1.6, 0, farB);
    spread(farB, 0, 1.6, far);
    const f = this.finish.uniforms;
    f.uFrom!.value = hdr.texture;
    f.uNear!.value = near.texture;
    f.uFar!.value = far.texture;
    f.uScale!.value.set(...scale);
    f.uTexel!.value.set(1 / hdr.width, 1 / hdr.height);
    f.uDepth!.value = hdr.depthTexture;
    f.uRange!.value.set(focus.near, focus.far);
    f.uFocus!.value = focus.distance;
    // A share of the picture's height, so an export matches the screen.
    f.uBlur!.value = focus.blur * 0.011 * height;
    r.setRenderTarget(null);
    r.setViewport(0, 0, width, height);
    r.setScissor(0, 0, width, height);
    r.setScissorTest(true);
    this.pass(r, this.finish, null);
    r.setScissorTest(false);
  }

  /** Give the memory back; the next Cinematic frame makes what it needs. */
  dispose(): void {
    this.hdr?.depthTexture?.dispose();
    this.hdr?.dispose();
    this.hdr = null;
    this.finish.uniforms.uDepth!.value = null;
    this.small.forEach((t) => t.dispose());
    this.small = [];
  }
}
