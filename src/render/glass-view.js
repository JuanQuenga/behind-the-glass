// Draws the hand through frosted glass:
//  1. the skin is rendered into 9 depth layers (each at a resolution matched to its blur),
//  2. each layer gets a separable gaussian whose radius doubles layer to layer,
//  3. a full-screen pass turns the summed density into transmitted light over the glass,
//     adds grain, clouding, seams, and (stain mode) dirt and prints stored in glass tiles.
import {
  Bone, BufferAttribute, BufferGeometry, Color, CustomBlending, DataTexture, DoubleSide, HalfFloatType,
  LinearFilter, LinearMipmapLinearFilter, Matrix4, MaxEquation, Mesh, NoBlending, OrthographicCamera,
  PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, Skeleton, SkinnedMesh, UnsignedByteType,
  Vector2, Vector3, Vector4, WebGLRenderTarget,
} from 'three';
import { JOINTS } from '../hand/rig.js';
import {
  blurFragment, compositeFragment, dirtFragment, handVertex, layerFragment, quadVertex, stampFragment,
} from './shaders.js';

export const LAYERS = 9;
const R0 = 0.055; // cm, blur radius of skin on the glass
const TILE = 40; // cm of glass per stain tile
const TILE_WRAP = 40960; // dirt pattern repeats (multiple of TILE)
const MAX_TILES = 24;

export class GlassView {
  scene = new Scene();
  quadScene = new Scene();
  quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  stampCam = new OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  layers = [];
  tiles = new Map();
  view = { w: 60, h: 36, pxPerCm: 25 };
  tileDensity = 12;
  stamps = 0;
  base = 0;

  constructor(renderer, rig, mesh, { msaa = 4 } = {}) {
    this.renderer = renderer;
    this.msaa = msaa;
    this.rig = rig;

    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(mesh.position, 3));
    geo.setAttribute('normal', new BufferAttribute(mesh.normal, 3));
    geo.setAttribute('skinIndex', new BufferAttribute(rig.skinIndex, 4));
    geo.setAttribute('skinWeight', new BufferAttribute(mesh.weights, 4));
    geo.setAttribute('aBend', new BufferAttribute(rig.wristBlend, 1));
    geo.setAttribute('aThin', new BufferAttribute(rig.thin, 1));
    geo.setIndex(new BufferAttribute(mesh.index, 1));

    this.bones = JOINTS.map(() => {
      const b = new Bone();
      b.matrixAutoUpdate = false;
      b.matrixWorldAutoUpdate = false;
      return b;
    });
    const skeleton = new Skeleton(this.bones, rig.bindInverse.map((m) => m.clone()));

    const shared = {
      uBendPivot: { value: rig.bend.pivot },
      uBendAxis: { value: rig.bend.axis },
      uBendAngle: { value: 0 },
      uSquish: { value: 0.3 },
    };
    const maxBlend = { blending: CustomBlending, blendEquation: MaxEquation, blendEquationAlpha: MaxEquation, depthTest: false, depthWrite: false };
    this.layerMat = new ShaderMaterial({
      vertexShader: handVertex,
      fragmentShader: layerFragment,
      uniforms: { ...shared, uLayer: { value: 0 }, uLayers: { value: LAYERS }, uR0: { value: R0 }, uSpread: { value: 0.42 }, uFade: { value: 28 } },
      blending: NoBlending,
      depthTest: true,
      depthWrite: true,
      // skin flattened on the glass can flip its triangles; culling them would punch holes
      side: DoubleSide,
    });
    this.stampMat = new ShaderMaterial({
      vertexShader: handVertex,
      fragmentShader: stampFragment,
      uniforms: { ...shared, uScale: { value: 1 }, uTips: { value: rig.tipCentres() } },
      ...maxBlend,
      side: DoubleSide,
    });

    this.hand = new SkinnedMesh(geo, this.layerMat);
    this.hand.bind(skeleton, new Matrix4());
    this.hand.frustumCulled = false;
    this.arm = new Mesh(forearmGeometry(), this.layerMat);
    this.arm.matrixAutoUpdate = false;
    this.arm.matrixWorldAutoUpdate = false;
    this.arm.frustumCulled = false;
    this.scene.add(this.hand, this.arm);

    this.blurMat = new ShaderMaterial({
      vertexShader: quadVertex,
      fragmentShader: blurFragment,
      uniforms: { tSrc: { value: null }, uDir: { value: new Vector2() }, uSigma: { value: 1 } },
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    });
    this.dirtMat = new ShaderMaterial({
      vertexShader: quadVertex,
      fragmentShader: dirtFragment,
      uniforms: { uRect: { value: new Vector4() } },
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    });
    this.blank = new DataTexture(new Uint8Array(4), 1, 1);
    this.blank.needsUpdate = true;

    const u = {
      uRect: { value: Array.from({ length: LAYERS }, () => new Vector4()) },
      uView: { value: new Vector2(60, 36) },
      uScroll: { value: 0 },
      uPane: { value: 36 },
      uPeriod: { value: 36 * 48 },
      uBright: { value: 0.96 },
      uEdge: { value: 0.12 },
      uGrain: { value: 1 },
      uDensity: { value: 3 },
      uContact: { value: 0.8 },
      uTint: { value: 1 },
      uStain: { value: 0 },
      uDirt: { value: 1 },
      uPrint: { value: 1.2 },
      uDark: { value: 0 },
      uLitPalm: { value: new Vector3(0.02, 0.07, 0.2) }, // dark mode: the hand glows HFC blue
      uLitTip: { value: new Vector3(0.04, 0.13, 0.36) },
      uTime: { value: 0 },
      tStainA: { value: this.blank }, tStainB: { value: this.blank }, tStainC: { value: this.blank },
      uStainA: { value: new Vector4(1e9, 1e9, 0, 0) }, uStainB: { value: new Vector4(1e9, 1e9, 0, 0) }, uStainC: { value: new Vector4(1e9, 1e9, 0, 0) },
    };
    for (let i = 0; i < LAYERS; i++) u[`tL${i}`] = { value: this.blank };
    this.compMat = new ShaderMaterial({
      vertexShader: quadVertex,
      fragmentShader: compositeFragment(LAYERS),
      uniforms: u,
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.compMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** (Re)build the layer targets for a viewport of w x h CSS px at `pxPerCm`. */
  setSize(widthPx, heightPx, pxPerCm) {
    this.view = { w: widthPx / pxPerCm, h: heightPx / pxPerCm, pxPerCm };
    this.compMat.uniforms.uView.value.set(this.view.w, this.view.h);
    for (const l of this.layers) {
      l.raster.dispose();
      l.tmp.dispose();
      l.out.dispose();
    }
    this.layers = [];
    for (let i = 0; i < LAYERS; i++) {
      const radius = R0 * 2 ** i;
      const pad = Math.min(40, 3 * radius + 1);
      const w = this.view.w + 2 * pad;
      const h = this.view.h + 2 * pad;
      const texel = Math.max(1 / pxPerCm, radius / 2.6); // the blur stays under ~2.6 texels sigma
      const tw = Math.max(4, Math.ceil(w / texel));
      const th = Math.max(4, Math.ceil(h / texel));
      const target = (samples, type, depthBuffer = false) =>
        new WebGLRenderTarget(tw, th, { type, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer, samples });
      const cam = new OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.1, 500);
      cam.position.z = 100;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      this.layers.push({
        raster: target(this.msaa, HalfFloatType, true),
        tmp: target(0, HalfFloatType),
        out: target(0, HalfFloatType),
        cam,
        sigma: new Vector2(radius / (w / tw), radius / (h / th)),
      });
      this.compMat.uniforms[`tL${i}`].value = this.layers[i].out.texture;
      this.compMat.uniforms.uRect.value[i].set(-w / 2, -h / 2, 1 / w, 1 / h);
    }
    this.tileDensity = Math.min(16, Math.max(8, pxPerCm * 0.55));
    // tiles are sized to the view width: start them over only if that changed
    const first = this.tiles.values().next().value;
    if (first && Math.abs(first.w - (this.view.w + 28)) > 0.5) this.clearStains();
  }

  /** Copy the rig's pose into the scene and settings into uniforms. */
  update(settings, scroll, time) {
    const rig = this.rig;
    for (let i = 0; i < this.bones.length; i++) this.bones[i].matrixWorld.copy(rig.world[i]);
    this.arm.matrixWorld.copy(rig.arm);
    const lu = this.layerMat.uniforms;
    lu.uBendAngle.value = rig.bend.angle;
    lu.uSpread.value = settings.spread;
    lu.uFade.value = settings.fade;
    lu.uSquish.value = settings.squish;
    this.stampMat.uniforms.uScale.value = settings.scale;

    const pane = this.view.h;
    const period = pane * 48;
    this.base = Math.floor(scroll / period) * period;
    const c = this.compMat.uniforms;
    c.uScroll.value = scroll - this.base;
    c.uPane.value = pane;
    c.uPeriod.value = period;
    c.uBright.value = settings.bright;
    c.uEdge.value = settings.edge;
    c.uGrain.value = settings.grain;
    c.uDensity.value = settings.density;
    c.uContact.value = settings.contact;
    c.uTint.value = settings.tint;
    c.uStain.value = settings.stain ? 1 : 0;
    c.uDirt.value = settings.dirt;
    c.uPrint.value = settings.print;
    c.uDark.value = settings.dark ?? 0;
    if (settings.litPalm) c.uLitPalm.value.fromArray(settings.litPalm);
    if (settings.litTip) c.uLitTip.value.fromArray(settings.litTip);
    c.uTime.value = time;
  }

  render(settings, scroll) {
    const r = this.renderer;
    const autoClear = r.autoClear;
    r.autoClear = false;
    r.setClearColor(0x000000, 0);
    this.hand.skeleton.update();
    this.hand.material = this.layerMat;
    this.arm.material = this.layerMat;
    for (let i = 0; i < this.layers.length; i++) {
      const l = this.layers[i];
      this.layerMat.uniforms.uLayer.value = i;
      r.setRenderTarget(l.raster);
      r.clear(true, true, false);
      r.render(this.scene, l.cam);
      this.#blur(l.raster.texture, l.tmp, l.sigma.x, 0);
      this.#blur(l.tmp.texture, l.out, l.sigma.y, 1);
    }
    if (settings.stain) this.#stamp(scroll);
    this.#pickTiles(scroll, settings.stain);
    r.setRenderTarget(null);
    r.setClearColor(new Color(1, 1, 1), 1);
    r.render(this.quadScene, this.quadCam);
    r.autoClear = autoClear;
  }

  #blur(src, dst, sigma, axis) {
    const u = this.blurMat.uniforms;
    u.tSrc.value = src;
    u.uDir.value.set(axis === 0 ? 1 / dst.width : 0, axis === 1 ? 1 / dst.height : 0);
    u.uSigma.value = Math.max(0.35, sigma);
    this.quad.material = this.blurMat;
    this.renderer.setRenderTarget(dst);
    this.renderer.render(this.quadScene, this.quadCam);
    this.quad.material = this.compMat;
  }

  /** stain tile `n` covers glass y in [n*TILE, (n+1)*TILE) (glass y = screen y - scroll) */
  #tile(n) {
    let t = this.tiles.get(n);
    if (t) return t;
    const x0 = -this.view.w / 2 - 14;
    const w = this.view.w + 28;
    const d = Math.min(this.tileDensity, 2048 / w);
    const rt = new WebGLRenderTarget(Math.ceil(w * d), Math.ceil(TILE * d), {
      type: UnsignedByteType,
      format: RGBAFormat,
      depthBuffer: false,
      minFilter: LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      generateMipmaps: true,
    });
    const wrapped = n * TILE - Math.round((n * TILE) / TILE_WRAP) * TILE_WRAP;
    this.dirtMat.uniforms.uRect.value.set(x0, wrapped, w, TILE);
    this.quad.material = this.dirtMat;
    this.renderer.setRenderTarget(rt);
    this.renderer.render(this.quadScene, this.quadCam);
    this.quad.material = this.compMat;
    t = { n, rt, x0, w };
    this.tiles.set(n, t);
    // keep the nearest tiles; the farthest go first
    while (this.tiles.size > MAX_TILES) {
      let far = null;
      for (const v of this.tiles.values()) if (!far || Math.abs(v.n - n) > Math.abs(far.n - n)) far = v;
      far.rt.dispose();
      this.tiles.delete(far.n);
    }
    return t;
  }

  #stamp(scroll) {
    const rig = this.rig;
    if (rig.contact.minDist > 0.22) return;
    let y0 = Infinity, y1 = -Infinity;
    for (const p of rig.padWorld) {
      if (p.z < -0.5) continue;
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    if (!Number.isFinite(y0)) return;
    const g0 = y0 - 2.5 - scroll;
    const g1 = y1 + 2.5 - scroll;
    const r = this.renderer;
    this.hand.material = this.stampMat;
    this.arm.visible = false;
    for (let n = Math.floor(g0 / TILE); n <= Math.floor(g1 / TILE); n++) {
      const t = this.#tile(n);
      const cam = this.stampCam;
      cam.left = t.x0;
      cam.right = t.x0 + t.w;
      cam.bottom = n * TILE + scroll;
      cam.top = (n + 1) * TILE + scroll;
      cam.position.set(0, 0, 100);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld();
      r.setRenderTarget(t.rt);
      r.render(this.scene, cam);
    }
    this.arm.visible = true;
    this.hand.material = this.layerMat;
    this.stamps++;
  }

  #pickTiles(scroll, create) {
    const c = this.compMat.uniforms;
    const g0 = -this.view.h / 2 - scroll;
    const g1 = this.view.h / 2 - scroll;
    const slots = ['A', 'B', 'C'];
    let s = 0;
    for (let n = Math.floor(g0 / TILE); n <= Math.floor(g1 / TILE) && s < 3; n++) {
      const t = create ? this.#tile(n) : this.tiles.get(n);
      if (!t) continue;
      c[`tStain${slots[s]}`].value = t.rt.texture;
      c[`uStain${slots[s]}`].value.set(t.x0, n * TILE + this.base, 1 / t.w, 1 / TILE);
      s++;
    }
    for (; s < 3; s++) {
      c[`tStain${slots[s]}`].value = this.blank;
      c[`uStain${slots[s]}`].value.set(1e9, 1e9, 0, 0);
    }
  }

  /** Diagnostics: read layer outputs back (float) and count texels that are NaN, Inf or out of
   *  range. `which`: layer indices to read. Returns per-layer counts and the largest value. */
  probeLayers(which) {
    const gl = this.renderer.getContext();
    const out = [];
    for (const i of which) {
      const l = this.layers[i];
      if (!l) continue;
      const w = l.out.width, h = l.out.height;
      const buf = new Float32Array(w * h * 4);
      this.renderer.setRenderTarget(l.out);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, buf);
      let bad = 0, max = 0, bx = -1, by = -1;
      for (let k = 0; k < buf.length; k++) {
        const v = buf[k];
        if (!Number.isFinite(v) || v < -1e-3 || v > 4) {
          bad++;
          if (bx < 0) { bx = (k >> 2) % w; by = Math.floor((k >> 2) / w); }
        } else if (v > max) max = v;
      }
      out.push({ layer: i, size: `${w}x${h}`, bad, max, at: bx >= 0 ? [bx / w, 1 - by / h] : null });
    }
    this.renderer.setRenderTarget(null);
    return out;
  }

  get tileCount() {
    return this.tiles.size;
  }

  /** count texels with visible oil in the tile holding glass y `gy` (for tests) */
  countStain(gy) {
    const t = this.tiles.get(Math.floor(gy / TILE));
    if (!t) return 0;
    const buf = new Uint8Array(t.rt.width * t.rt.height * 4);
    this.renderer.readRenderTargetPixels(t.rt, 0, 0, t.rt.width, t.rt.height, buf);
    let n = 0;
    for (let i = 0; i < buf.length; i += 4) if (buf[i] > 8) n++;
    return n;
  }

  clearStains() {
    for (const t of this.tiles.values()) t.rt.dispose();
    this.tiles.clear();
  }

  dispose() {
    for (const l of this.layers) {
      l.raster.dispose();
      l.tmp.dispose();
      l.out.dispose();
    }
    this.clearStains();
    this.blank.dispose();
    this.hand.geometry.dispose();
    this.arm.geometry.dispose();
    this.quad.geometry.dispose();
    for (const m of [this.layerMat, this.stampMat, this.blurMat, this.compMat, this.dirtMat]) m.dispose();
    this.hand.skeleton.dispose();
  }
}

/** a tapering elliptical tube for the forearm (cm, along +z from the wrist) */
function forearmGeometry() {
  const rings = 16, segs = 28, length = 50;
  const pos = [], nrm = [], idx = [];
  for (let i = 0; i <= rings; i++) {
    const z = (i / rings) ** 1.4 * length;
    const t = z / length;
    const a = 2.75 + 2.2 * t - 0.6 * t * t;
    const b = 1.95 + 2.6 * t - 0.5 * t * t;
    for (let j = 0; j <= segs; j++) {
      const th = (j / segs) * Math.PI * 2;
      const c = Math.cos(th), s = Math.sin(th);
      pos.push(a * c, b * s, z);
      const nx = c / a, ny = s / b, l = Math.hypot(nx, ny);
      nrm.push(nx / l, ny / l, 0);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const p = i * (segs + 1) + j, q = p + segs + 1;
      idx.push(p, p + 1, q, p + 1, q + 1, q);
    }
  }
  const n = pos.length / 3;
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  g.setAttribute('aBend', new BufferAttribute(new Float32Array(n), 1));
  g.setAttribute('aThin', new BufferAttribute(new Float32Array(n), 1));
  g.setIndex(idx);
  return g;
}
