// Three.js render pipeline: the game draws into a 256x240 NES-sized target,
// which is shown on a CRT-styled quad and finished with postprocessing.
import * as THREE from 'three';
import {
  EffectComposer, RenderPass, EffectPass, BloomEffect, VignetteEffect,
  ChromaticAberrationEffect, NoiseEffect, BlendFunction,
} from 'postprocessing';

export const W = 256, H = 240;
const PAR = 8 / 7; // NES pixel aspect ratio

/** One instanced draw call for every sprite in the frame. */
export class SpriteBatch {
  constructor(texture, atlas, capacity = 3000) {
    this.atlas = atlas; this.cap = capacity; this.n = 0;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    const mk = (size) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aPos = mk(3); this.aSize = mk(2); this.aUV = mk(4); this.aTint = mk(4); this.aFlip = mk(1);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iSize', this.aSize); g.setAttribute('iUV', this.aUV);
    g.setAttribute('iTint', this.aTint); g.setAttribute('iFlip', this.aFlip);
    g.instanceCount = 0;
    const tw = texture.image.width, th = texture.image.height;
    this.tw = tw; this.th = th;
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: texture } },
      vertexShader: /* glsl */`
        attribute vec3 iPos; attribute vec2 iSize; attribute vec4 iUV; attribute vec4 iTint; attribute float iFlip;
        varying vec2 vUv; varying vec4 vTint;
        void main() {
          vec2 p = position.xy;
          float u = iFlip > 0.5 ? 1.0 - p.x : p.x;
          vUv = vec2(mix(iUV.x, iUV.z, u), mix(iUV.y, iUV.w, p.y));
          vTint = iTint;
          vec3 wp = vec3(iPos.x + p.x * iSize.x, -(iPos.y + p.y * iSize.y), iPos.z);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D map; varying vec2 vUv; varying vec4 vTint;
        void main() {
          vec4 c = texture2D(map, vUv);
          if (c.a < 0.5) discard;
          vec3 col = mix(c.rgb * vTint.rgb, vec3(1.0), vTint.a);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.geo = g;
  }
  begin() { this.n = 0; }
  /** Draw atlas frame `name` with its anchor at world (x, y). flip mirrors around the anchor. */
  draw(name, x, y, z = 5, { flip = false, tint = null, flash = 0 } = {}) {
    const f = this.atlas[name]; if (!f || this.n >= this.cap) return;
    const i = this.n++;
    const left = flip ? Math.round(x) - (f.w - f.ax) : Math.round(x) - f.ax;
    const top = Math.round(y) - f.ay;
    this.aPos.array.set([left, top, z], i * 3);
    this.aSize.array.set([f.w, f.h], i * 2);
    this.aUV.array.set([f.x / this.tw, f.y / this.th, (f.x + f.w) / this.tw, (f.y + f.h) / this.th], i * 4);
    const t = tint || [1, 1, 1];
    this.aTint.array.set([t[0], t[1], t[2], flash], i * 4);
    this.aFlip.array[i] = flip ? 1 : 0;
  }
  end() {
    for (const a of [this.aPos, this.aSize, this.aUV, this.aTint, this.aFlip]) a.needsUpdate = true;
    this.geo.instanceCount = this.n;
  }
}

export class Renderer {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.LinearSRGBColorSpace; // keep raw NES palette values
    r.setClearColor(0x000000, 1);

    // game scene (NES pixels, y down in world units)
    this.scene = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(0, W, 0, -H, -100, 100);
    this.cam.position.z = 50;
    this.rt = new THREE.WebGLRenderTarget(W, H, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });

    // CRT display quad
    this.displayScene = new THREE.Scene();
    this.displayCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.crt = { value: 1 };
    this.fade = { value: 1 };
    this.quadMat = new THREE.ShaderMaterial({
      uniforms: { tDiffuse: { value: this.rt.texture }, crt: this.crt, fade: this.fade, time: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse; uniform float crt; uniform float fade; uniform float time; varying vec2 vUv;
        vec2 curve(vec2 uv) { uv = uv * 2.0 - 1.0; vec2 o = abs(uv.yx) / vec2(7.0, 5.5); uv += uv * o * o; return uv * 0.5 + 0.5; }
        void main() {
          vec2 uv = mix(vUv, curve(vUv), crt);
          if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
          vec3 c = texture2D(tDiffuse, uv).rgb;
          // slight horizontal bleed like composite video
          vec3 cl = texture2D(tDiffuse, uv - vec2(0.5 / 256.0, 0.0)).rgb;
          c = mix(c, (c + cl) * 0.5, 0.35 * crt);
          float line = 0.5 + 0.5 * cos(uv.y * 240.0 * 6.2831853);
          c *= mix(1.0, 0.78 + 0.22 * line, crt);
          float m = mod(gl_FragCoord.x, 3.0);
          vec3 mask = m < 1.0 ? vec3(1.0, 0.9, 0.9) : m < 2.0 ? vec3(0.9, 1.0, 0.9) : vec3(0.9, 0.9, 1.0);
          c *= mix(vec3(1.0), mask, 0.5 * crt);
          c *= 1.0 + 0.18 * crt;
          gl_FragColor = vec4(c * fade, 1.0);
        }`,
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.quadMat);
    this.displayScene.add(this.quad);

    // postprocessing: soft bloom on bright pixels, subtle fringe, vignette and grain
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.displayScene, this.displayCam));
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 0.62, luminanceSmoothing: 0.2, intensity: 0.55, radius: 0.6 });
    this.chroma = new ChromaticAberrationEffect({ offset: new THREE.Vector2(0.0007, 0.0004), radialModulation: true, modulationOffset: 0.3 });
    this.vignette = new VignetteEffect({ offset: 0.3, darkness: 0.55 });
    this.noise = new NoiseEffect({ blendFunction: BlendFunction.OVERLAY, premultiply: false });
    this.noise.blendMode.opacity.value = 0.06;
    this.effectPass = new EffectPass(this.displayCam, this.bloom, this.chroma, this.vignette, this.noise);
    this.composer.addPass(this.effectPass);

    this.shake = { x: 0, y: 0 };
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    const target = (W * PAR) / H;
    const sx = w / h > target ? (h * target) / w : 1;
    const sy = w / h > target ? 1 : w / target / h;
    this.quad.scale.set(sx, sy, 1);
  }
  setCrt(on) {
    this.crt.value = on ? 1 : 0;
    this.effectPass.enabled = true;
    this.noise.blendMode.opacity.value = on ? 0.06 : 0;
    this.chroma.offset.set(on ? 0.0007 : 0, on ? 0.0004 : 0);
    this.vignette.darkness = on ? 0.55 : 0;
  }
  render(camX, dt) {
    this.cam.position.x = Math.round(camX + this.shake.x);
    this.cam.position.y = Math.round(this.shake.y);
    this.quadMat.uniforms.time.value += dt;
    this.renderer.setRenderTarget(this.rt);
    this.renderer.clear();
    this.renderer.render(this.scene, this.cam);
    this.renderer.setRenderTarget(null);
    this.composer.render(dt);
  }
}

export function pixelTexture(img) {
  const t = new THREE.Texture(img);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  t.flipY = false; t.needsUpdate = true;
  return t;
}

/** A static image (stage map / title) drawn as a plane with its top-left at (x, y). */
export function imagePlane(img, z) {
  const t = new THREE.Texture(img);
  t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(img.width, img.height), new THREE.MeshBasicMaterial({ map: t }));
  m.userData.w = img.width; m.userData.h = img.height;
  m.position.set(img.width / 2, -img.height / 2, z);
  return m;
}
