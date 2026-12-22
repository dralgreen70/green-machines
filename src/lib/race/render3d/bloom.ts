import * as THREE from "three";

const VERTEX = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * The Cinematic finish: the race is drawn into a high-range picture, the
 * brightest highlights spread into a soft glow at low resolution, and both
 * are tone mapped together. Sharpness comes from the full-size picture, so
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
      `varying vec2 vUv; uniform sampler2D uFrom, uNear, uFar; uniform vec2 uScale;
      void main(){
        vec3 c = texture2D(uFrom, vUv * uScale).rgb;
        c += texture2D(uNear, vUv).rgb * 0.16 + texture2D(uFar, vUv).rgb * 0.20;
        vec2 q = vUv - 0.5;
        c *= 1.0 - 0.32 * smoothstep(0.18, 0.62, dot(q, q));
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
      { uFrom: { value: null }, uNear: { value: null }, uFar: { value: null }, uScale: { value: new THREE.Vector2(1, 1) } },
      true
    );
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.bright);
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Where the race should be drawn: at least this big, with this corner in use. */
  target(fullW: number, fullH: number, width: number, height: number): THREE.WebGLRenderTarget {
    if (!this.hdr || this.hdr.width !== fullW || this.hdr.height !== fullH) {
      this.hdr?.dispose();
      this.hdr = new THREE.WebGLRenderTarget(fullW, fullH, { type: THREE.HalfFloatType, samples: 4 });
    }
    this.hdr.viewport.set(0, 0, width, height);
    this.hdr.scissor.set(0, 0, width, height);
    this.hdr.scissorTest = true;
    return this.hdr;
  }

  private pass(r: THREE.WebGLRenderer, material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    r.setRenderTarget(to);
    r.render(this.scene, this.camera);
  }

  /** Finish the picture into the bottom-left of the visible canvas. */
  present(r: THREE.WebGLRenderer, width: number, height: number): void {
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
    r.setRenderTarget(null);
    r.setViewport(0, 0, width, height);
    r.setScissor(0, 0, width, height);
    r.setScissorTest(true);
    this.pass(r, this.finish, null);
    r.setScissorTest(false);
  }

  /** Give the memory back; the next Cinematic frame makes what it needs. */
  dispose(): void {
    this.hdr?.dispose();
    this.hdr = null;
    this.small.forEach((t) => t.dispose());
    this.small = [];
  }
}
