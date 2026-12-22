import * as THREE from "three";

/**
 * Smoother edges for Standard. The browser already smooths the outlines of
 * objects; this catches what it can't, like sparkle on the water and thin
 * lines on the pool floor. Works on the finished picture (FXAA), so it costs
 * one copy and one light pass.
 */
export class EdgeSmoother {
  private copy: THREE.FramebufferTexture | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.Camera();
  private origin = new THREE.Vector2(0, 0);
  private uniforms = { uFrom: { value: null as THREE.Texture | null }, uTexel: { value: new THREE.Vector2() } };

  constructor() {
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: `varying vec2 vUv; uniform sampler2D uFrom; uniform vec2 uTexel;
          vec3 at(vec2 o){ return texture2D(uFrom, vUv + o * uTexel).rgb; }
          float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
          void main(){
            vec3 here = at(vec2(0.0));
            float m = luma(here);
            float nw = luma(at(vec2(-1.0, 1.0))), ne = luma(at(vec2(1.0))), sw = luma(at(vec2(-1.0))), se = luma(at(vec2(1.0, -1.0)));
            float lo = min(m, min(min(nw, ne), min(sw, se))), hi = max(m, max(max(nw, ne), max(sw, se)));
            gl_FragColor = vec4(here, 1.0);
            if (hi - lo < max(0.04, hi * 0.125)) return;
            // Blur along the edge, never across it.
            vec2 dir = vec2((nw + ne) - (sw + se), (nw + sw) - (ne + se));
            float ease = max((nw + ne + sw + se) * 0.03125, 0.0078);
            dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + ease), -6.0, 6.0);
            vec3 near = 0.5 * (at(dir * -0.1667) + at(dir * 0.1667));
            vec3 wide = near * 0.5 + 0.25 * (at(dir * -0.5) + at(dir * 0.5));
            float w = luma(wide);
            gl_FragColor.rgb = w < lo || w > hi ? near : wide;
          }`,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      })
    );
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /** Smooth the bottom-left `width`×`height` of the visible canvas in place. */
  apply(r: THREE.WebGLRenderer, width: number, height: number): void {
    if (!this.copy || this.copy.image.width !== width || this.copy.image.height !== height) {
      this.copy?.dispose();
      this.copy = new THREE.FramebufferTexture(width, height);
      this.copy.minFilter = this.copy.magFilter = THREE.LinearFilter;
    }
    r.copyFramebufferToTexture(this.copy, this.origin);
    this.uniforms.uFrom.value = this.copy;
    this.uniforms.uTexel.value.set(1 / width, 1 / height);
    r.render(this.scene, this.camera);
  }

  dispose(): void {
    this.copy?.dispose();
    this.copy = null;
    this.uniforms.uFrom.value = null;
  }
}
