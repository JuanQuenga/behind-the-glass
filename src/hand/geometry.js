// Loading the WebXR "generic-hand" glTF and smoothing it with Loop subdivision.
// The model is ~1.2k unique vertices; two Loop levels give ~18k.

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

/** Minimal GLB reader: returns the joint nodes and the skinned primitive as flat arrays. */
export function readGlb(buffer) {
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  let json = null;
  let bin = null;
  for (let at = 12; at < buffer.byteLength; ) {
    const length = view.getUint32(at, true);
    const type = view.getUint32(at + 4, true);
    const start = at + 8;
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, start, length)));
    else if (type === 0x004e4942) bin = new DataView(buffer, start, length);
    at = start + length;
  }
  if (!json || !bin) throw new Error('GLB without JSON or BIN chunk');

  const accessor = (index) => {
    const acc = json.accessors[index];
    const bv = json.bufferViews[acc.bufferView];
    const n = COMPONENTS[acc.type];
    const ct = acc.componentType;
    const size = ct === 5126 || ct === 5125 ? 4 : ct === 5123 || ct === 5122 ? 2 : 1;
    const stride = bv.byteStride ?? n * size;
    const base = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const out = new Float64Array(acc.count * n);
    for (let i = 0; i < acc.count; i++) {
      for (let c = 0; c < n; c++) {
        const p = base + i * stride + c * size;
        let v;
        if (ct === 5126) v = bin.getFloat32(p, true);
        else if (ct === 5125) v = bin.getUint32(p, true);
        else if (ct === 5123) v = bin.getUint16(p, true) / (acc.normalized ? 65535 : 1);
        else if (ct === 5121) v = bin.getUint8(p) / (acc.normalized ? 255 : 1);
        else if (ct === 5122) v = Math.max(-1, bin.getInt16(p, true) / (acc.normalized ? 32767 : 1));
        else v = Math.max(-1, bin.getInt8(p) / (acc.normalized ? 127 : 1));
        out[i * n + c] = v;
      }
    }
    return out;
  };

  const meshNode = json.nodes.find((n) => n.mesh !== undefined && n.skin !== undefined);
  if (!meshNode) throw new Error('GLB has no skinned mesh');
  const prim = json.meshes[meshNode.mesh].primitives[0];
  const skin = json.skins[meshNode.skin];
  return {
    nodes: json.nodes.map((n) => ({
      name: n.name ?? '',
      t: n.translation ?? [0, 0, 0],
      r: n.rotation ?? [0, 0, 0, 1],
    })),
    skinJoints: skin.joints,
    position: Float32Array.from(accessor(prim.attributes.POSITION)),
    joints: Uint16Array.from(accessor(prim.attributes.JOINTS_0)),
    weights: Float32Array.from(accessor(prim.attributes.WEIGHTS_0)),
    index: Uint32Array.from(accessor(prim.indices)),
  };
}

/** Merge vertices that share a position (UV seams split them), so subdivision sees one surface. */
function weld(mesh) {
  const count = mesh.position.length / 3;
  const remap = new Uint32Array(count);
  const keys = new Map();
  const keep = [];
  for (let i = 0; i < count; i++) {
    const k = [0, 1, 2].map((c) => Math.round(mesh.position[i * 3 + c] * 1e6)).join(',');
    let id = keys.get(k);
    if (id === undefined) {
      id = keep.length;
      keys.set(k, id);
      keep.push(i);
    }
    remap[i] = id;
  }
  const position = new Float32Array(keep.length * 3);
  const joints = new Uint16Array(keep.length * 4);
  const weights = new Float32Array(keep.length * 4);
  keep.forEach((src, dst) => {
    position.set(mesh.position.subarray(src * 3, src * 3 + 3), dst * 3);
    joints.set(mesh.joints.subarray(src * 4, src * 4 + 4), dst * 4);
    weights.set(mesh.weights.subarray(src * 4, src * 4 + 4), dst * 4);
  });
  const index = new Uint32Array(mesh.index.length);
  for (let i = 0; i < index.length; i++) index[i] = remap[mesh.index[i]];
  // drop triangles that collapsed in the weld
  const tris = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    if (a !== b && b !== c && c !== a) tris.push(a, b, c);
  }
  return { position, joints, weights, index: Uint32Array.from(tris) };
}

/** Blend skin influences of several source vertices into slot `dst` (top four, renormalised). */
function mixInfluences(src, out, dst, parts) {
  const acc = new Map();
  for (const [v, w] of parts) {
    for (let k = 0; k < 4; k++) {
      const wt = src.weights[v * 4 + k] * w;
      if (wt > 0) acc.set(src.joints[v * 4 + k], (acc.get(src.joints[v * 4 + k]) ?? 0) + wt);
    }
  }
  const top = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4);
  const sum = top.reduce((s, [, w]) => s + w, 0) || 1;
  for (let k = 0; k < 4; k++) {
    out.joints[dst * 4 + k] = top[k]?.[0] ?? 0;
    out.weights[dst * 4 + k] = (top[k]?.[1] ?? 0) / sum;
  }
}

/** One level of Loop subdivision (with boundary rules), carrying skin weights along. */
function loopOnce(mesh) {
  const nv = mesh.position.length / 3;
  const P = mesh.position;
  const I = mesh.index;
  const edges = new Map();
  const key = (a, b) => (a < b ? a * nv + b : b * nv + a);
  for (let t = 0; t < I.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = I[t + e], b = I[t + ((e + 1) % 3)], opp = I[t + ((e + 2) % 3)];
      const k = key(a, b);
      let edge = edges.get(k);
      if (!edge) {
        edge = { a: Math.min(a, b), b: Math.max(a, b), opp: [], id: nv + edges.size };
        edges.set(k, edge);
      }
      edge.opp.push(opp);
    }
  }
  const total = nv + edges.size;
  const out = {
    position: new Float32Array(total * 3),
    joints: new Uint16Array(total * 4),
    weights: new Float32Array(total * 4),
    index: new Uint32Array(I.length * 4),
  };
  const ring = Array.from({ length: nv }, () => []);
  const border = Array.from({ length: nv }, () => []);
  for (const e of edges.values()) {
    ring[e.a].push(e.b);
    ring[e.b].push(e.a);
    if (e.opp.length < 2) {
      border[e.a].push(e.b);
      border[e.b].push(e.a);
    }
  }
  // even (old) vertices
  for (let v = 0; v < nv; v++) {
    for (let c = 0; c < 3; c++) {
      let p;
      if (border[v].length >= 2) {
        const [a, b] = border[v];
        p = 0.75 * P[v * 3 + c] + 0.125 * (P[a * 3 + c] + P[b * 3 + c]);
      } else {
        const n = ring[v].length;
        const beta = n > 3 ? 3 / (8 * n) : 3 / 16;
        let s = 0;
        for (const u of ring[v]) s += P[u * 3 + c];
        p = (1 - n * beta) * P[v * 3 + c] + beta * s;
      }
      out.position[v * 3 + c] = p;
    }
    out.joints.set(mesh.joints.subarray(v * 4, v * 4 + 4), v * 4);
    out.weights.set(mesh.weights.subarray(v * 4, v * 4 + 4), v * 4);
  }
  // odd (edge) vertices
  for (const e of edges.values()) {
    for (let c = 0; c < 3; c++) {
      out.position[e.id * 3 + c] =
        e.opp.length === 2
          ? 0.375 * (P[e.a * 3 + c] + P[e.b * 3 + c]) + 0.125 * (P[e.opp[0] * 3 + c] + P[e.opp[1] * 3 + c])
          : 0.5 * (P[e.a * 3 + c] + P[e.b * 3 + c]);
    }
    mixInfluences(mesh, out, e.id, [[e.a, 0.5], [e.b, 0.5]]);
  }
  for (let t = 0, o = 0; t < I.length; t += 3, o += 12) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ab = edges.get(key(a, b)).id, bc = edges.get(key(b, c)).id, ca = edges.get(key(c, a)).id;
    out.index.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], o);
  }
  return out;
}

function vertexNormals(mesh) {
  const N = new Float32Array(mesh.position.length);
  const P = mesh.position;
  const I = mesh.index;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      N[i] += nx;
      N[i + 1] += ny;
      N[i + 2] += nz;
    }
  }
  for (let i = 0; i < N.length; i += 3) {
    const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1;
    N[i] /= l;
    N[i + 1] /= l;
    N[i + 2] /= l;
  }
  return N;
}

/** Weld, subdivide `levels` times, recompute normals. */
export function smoothHand(raw, levels = 2) {
  let mesh = weld(raw);
  for (let i = 0; i < levels; i++) mesh = loopOnce(mesh);
  return { ...mesh, normal: vertexNormals(mesh), nodes: raw.nodes, skinJoints: raw.skinJoints };
}
