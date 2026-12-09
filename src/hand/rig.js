// A procedural rig for the WebXR 25-joint hand: poses the joints from a handful of numbers
// (position, distance from the glass, tilt, per-finger curl / spread / arch) and keeps the
// fingers from going through the glass. World units are centimetres; the glass is z = 0 and
// the hand lives behind it (z < 0), palm facing the viewer.
import { Matrix4, Quaternion, Vector3 } from 'three';

export const JOINTS = [
  'wrist',
  'thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip',
  'index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip',
  'middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal', 'middle-finger-tip',
  'ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal', 'ring-finger-tip',
  'pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal', 'pinky-finger-tip',
];
export const FINGERS = [
  [1, 2, 3, 4],
  [5, 6, 7, 8, 9],
  [10, 11, 12, 13, 14],
  [15, 16, 17, 18, 19],
  [20, 21, 22, 23, 24],
];
const PARENT = JOINTS.map((_, j) => (j === 0 ? -1 : FINGERS.some((f) => f[0] === j) ? 0 : j - 1));
const PALM_JOINTS = new Set([0, 1, 5, 10, 15, 20]);
const SPREAD_RANGE = [0.3, 0.14, 0.02, 0.1, 0.2];
const CUP = [0, 0, 0, 0.06, 0.13];
// while the hand lets go, once it's 1 cm clear: how fast (per 1/120 s solve tick) a finger the
// glass held back may curl back to its own pose (closer than that it holds its shape)
const RELAX = 0.012;

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

export function restPose() {
  return {
    x: 0, y: 0, dist: 10, pitch: 0, yaw: 0, roll: 0, scale: 1,
    curl: [1, 1, 1, 1, 1],
    spread: [0.3, 0.3, 0.3, 0.3, 0.3],
    arch: [0, 0, 0, 0, 0],
    reach: [0, 0, 0, 0, 0],
    cup: 0,
    thumb: 0, // thumb sweep toward (+) / away from (-) the glass
    allow: 0.2,
    release: false, // letting go of the glass: held fingers relax slowly (see RELAX)
  };
}

const smooth01 = (t) => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};

export class HandRig {
  bind = [];
  bindInverse = [];
  local = [];
  world = JOINTS.map(() => new Matrix4());
  root = new Matrix4();
  align = new Matrix4();
  pivot = new Vector3();
  palmNormal = new Vector3();
  armward = new Vector3();
  thumbLift = new Vector3();
  spreadSign = [1, 1, 1, 1, 1];
  flat = [0, 0, 0, 0, 0];
  pads = [];
  padWorld = [];
  fingerPads = [[], [], [], [], []];
  tipPads = [[], [], [], [], []];
  arm = new Matrix4();
  bend = { pivot: new Vector3(), axis: new Vector3(1, 0, 0), angle: 0 };
  contact = { minDist: Infinity, palm: 0, tips: [false, false, false, false, false], count: 0, held: [0, 0, 0, 0, 0] };
  curlOut = [1, 1, 1, 1, 1];

  /** `mesh`: output of smoothHand(); builds bind data, skin attributes and contact pads. */
  constructor(mesh) {
    const byName = new Map(mesh.nodes.map((n, i) => [n.name, i]));
    for (const name of JOINTS) {
      const i = byName.get(name);
      if (i === undefined) throw new Error(`hand model has no joint "${name}"`);
      const n = mesh.nodes[i];
      const m = new Matrix4().compose(new Vector3(...n.t), new Quaternion(...n.r).normalize(), new Vector3(1, 1, 1));
      this.bind.push(m);
      this.bindInverse.push(m.clone().invert());
    }
    JOINTS.forEach((_, j) => {
      const p = PARENT[j];
      this.local.push(p < 0 ? this.bind[j].clone() : this.bindInverse[p].clone().multiply(this.bind[j]));
    });

    // skin indices: glTF skin slot -> our joint order
    const slot = mesh.skinJoints.map((node) => JOINTS.indexOf(mesh.nodes[node].name));
    if (slot.some((s) => s < 0)) throw new Error('hand skin uses a joint outside the WebXR 25');
    const vcount = mesh.position.length / 3;
    this.skinIndex = new Uint16Array(mesh.joints.length);
    for (let i = 0; i < mesh.joints.length; i++) this.skinIndex[i] = slot[mesh.joints[i]];

    // how thin the skin is (fingertips pass red light): from the joints a vertex follows
    const thinByJoint = JOINTS.map((n) =>
      /tip|distal/.test(n) ? 1 : /intermediate/.test(n) ? 0.6 : /proximal/.test(n) ? (n.startsWith('thumb') ? 0.45 : 0.3) : 0,
    );
    this.thin = new Float32Array(vcount);
    for (let v = 0; v < vcount; v++) {
      let t = 0;
      for (let k = 0; k < 4; k++) t += mesh.weights[v * 4 + k] * thinByJoint[this.skinIndex[v * 4 + k]];
      this.thin[v] = t;
    }

    const jointPos = (j) => new Vector3().setFromMatrixPosition(this.bind[j]);
    const jointDir = (j, d) => d.clone().transformDirection(this.bind[j]);

    // skin past the wrist follows the forearm a little (blend weight per vertex)
    const wrist = jointPos(0);
    this.armward.copy(jointPos(10)).sub(jointPos(14)).normalize();
    this.wristBlend = new Float32Array(vcount);
    const v3 = new Vector3();
    for (let v = 0; v < vcount; v++) {
      const along = v3.fromArray(mesh.position, v * 3).sub(wrist).dot(this.armward);
      this.wristBlend[v] = smooth01((along + 0.004) / 0.03);
    }

    // contact pads: the most palmar vertex in small bins of each bone (joint space -Y is palmar)
    const dominant = new Uint16Array(vcount);
    for (let v = 0; v < vcount; v++) {
      let best = -1;
      for (let k = 0; k < 4; k++) {
        if (mesh.weights[v * 4 + k] > best) {
          best = mesh.weights[v * 4 + k];
          dominant[v] = this.skinIndex[v * 4 + k];
        }
      }
    }
    const quantile = (arr, q) => arr[Math.min(arr.length - 1, Math.floor(q * arr.length))];
    for (let j = 0; j < JOINTS.length; j++) {
      const verts = [];
      for (let v = 0; v < vcount; v++) {
        if (dominant[v] === j) verts.push({ p: new Vector3().fromArray(mesh.position, v * 3).applyMatrix4(this.bindInverse[j]), v });
      }
      if (!verts.length) continue;
      const palm = PALM_JOINTS.has(j);
      const nz = palm ? 4 : 3;
      const nx = palm ? 3 : 1;
      const zs = verts.map((e) => e.p.z).sort((a, b) => a - b);
      const xs = verts.map((e) => e.p.x).sort((a, b) => a - b);
      for (let a = 0; a < nz; a++) {
        for (let b = 0; b < nx; b++) {
          const z0 = quantile(zs, a / nz), z1 = a === nz - 1 ? Infinity : quantile(zs, (a + 1) / nz);
          const x0 = quantile(xs, b / nx), x1 = b === nx - 1 ? Infinity : quantile(xs, (b + 1) / nx);
          let pick = null;
          for (const e of verts) {
            if (e.p.z >= z0 && e.p.z < z1 && e.p.x >= x0 && e.p.x < x1 && (!pick || e.p.y < pick.p.y)) pick = e;
          }
          if (pick) {
            this.pads.push({
              joint: j,
              local: pick.p.clone(),
              bind: new Vector3().fromArray(mesh.position, pick.v * 3),
              blend: this.wristBlend[pick.v],
              palm,
            });
          }
        }
      }
    }
    this.pads.forEach((pad, i) => {
      this.padWorld.push(new Vector3());
      const f = FINGERS.findIndex((ch) => ch.includes(pad.joint));
      if (f >= 0) {
        const ch = FINGERS[f];
        if (ch.indexOf(pad.joint) >= ch.length - 3) this.fingerPads[f].push(i);
        if (pad.joint === ch[ch.length - 2]) this.tipPads[f].push(i);
      }
    });

    // palm frame: normal out of the palm, levelled so the heel and the knuckle pads sit flat
    const n0 = jointDir(10, new Vector3(0, -1, 0)).add(jointDir(0, new Vector3(0, -1, 0))).normalize();
    const mostPalmar = (list) => list.reduce((a, b) => (!a || b.bind.dot(n0) > a.bind.dot(n0) ? b : a), null).bind;
    const heel = mostPalmar(this.pads.filter((p) => p.joint === 0 && p.blend < 0.05));
    const knuckles = [5, 10, 15, 20].map((j) => {
      const own = this.pads.filter((p) => p.joint === j);
      const meanZ = own.reduce((s, p) => s + p.local.z, 0) / own.length;
      const distal = own.filter((p) => p.local.z < meanZ);
      return mostPalmar(distal.length ? distal : own);
    });
    const knuckleMid = knuckles.reduce((s, k) => s.add(k), new Vector3()).multiplyScalar(1 / knuckles.length);
    const across = knuckleMid.clone().sub(heel).normalize();
    this.palmNormal.copy(n0).addScaledVector(across, -n0.dot(across)).normalize();

    const up = jointPos(14).sub(jointPos(10));
    up.addScaledVector(this.palmNormal, -up.dot(this.palmNormal)).normalize();
    const side = new Vector3().crossVectors(up, this.palmNormal);
    this.align.makeBasis(side, up, this.palmNormal).transpose();

    const centre = [0, 6, 11, 16, 21].reduce((s, j) => s.add(jointPos(j)), new Vector3()).multiplyScalar(1 / 5);
    let reach = -Infinity;
    for (const k of [heel, ...knuckles]) reach = Math.max(reach, k.clone().sub(centre).dot(this.palmNormal));
    this.pivot.copy(centre).addScaledVector(this.palmNormal, reach);

    // thumb swings toward the glass about this axis (in its metacarpal's frame)
    const nThumb = this.palmNormal.clone().transformDirection(new Matrix4().extractRotation(this.bindInverse[1]));
    this.thumbLift.crossVectors(new Vector3(0, 0, -1), nThumb).normalize();

    this.#calibrate();
  }

  /** Fit the per-finger "flat" angle (curl 0 = finger pads just on the glass with the palm on it),
   *  and which way each finger spreads away from the middle finger. */
  #calibrate() {
    const pose = restPose();
    pose.dist = 0;
    pose.curl = [0, 0, 0, 0, 0];
    pose.spread = [0, 0, 0, 0, 0];
    this.#placeRoot(pose);
    for (let f = 0; f < 5; f++) {
      let lo = -0.8, hi = 1.4;
      for (let it = 0; it < 32; it++) {
        const mid = (lo + hi) / 2;
        this.flat[f] = mid;
        this.#chain(f, 0, 0, pose);
        if (this.#tipPen(f) > 0) lo = mid;
        else hi = mid;
      }
      this.flat[f] = hi;
    }
    // spread direction: positive spread should take the fingertip away from the middle finger
    const tip = new Vector3();
    for (const f of [0, 1, 3, 4]) {
      this.#chain(2, 0, 0, pose);
      const mid = new Vector3().setFromMatrixPosition(this.world[14]);
      this.spreadSign[f] = 1;
      pose.spread[f] = 0;
      this.#chain(f, 0, 0, pose);
      const d0 = tip.setFromMatrixPosition(this.world[FINGERS[f].at(-1)]).distanceTo(mid);
      pose.spread[f] = 0.5;
      this.#chain(f, 0, 0, pose);
      const d1 = tip.setFromMatrixPosition(this.world[FINGERS[f].at(-1)]).distanceTo(mid);
      pose.spread[f] = 0;
      this.spreadSign[f] = d1 >= d0 ? 1 : -1;
    }
  }

  /** Centres of the five fingertip pads in bind space (cm) — the whorls of the prints. */
  tipCentres() {
    return FINGERS.map((ch) => {
      const own = this.pads.filter((p) => p.joint === ch[ch.length - 2]);
      return own.reduce((s, p) => s.add(p.bind), new Vector3()).multiplyScalar(100 / Math.max(1, own.length));
    });
  }

  #solved = [NaN, NaN, NaN, NaN, NaN];
  #q = new Quaternion();
  #qa = new Quaternion();
  #m = new Matrix4();
  #m2 = new Matrix4();
  #m3 = new Matrix4();
  #v = new Vector3();

  #placeRoot(pose) {
    const q = this.#q.setFromAxisAngle(Z, pose.roll)
      .multiply(this.#qa.setFromAxisAngle(X, pose.pitch))
      .multiply(this.#qa.setFromAxisAngle(Y, pose.yaw));
    const s = 100 * pose.scale;
    this.root.compose(this.#v.set(pose.x, pose.y, -pose.dist), q, new Vector3(s, s, s))
      .multiply(this.align)
      .multiply(this.#m.makeTranslation(-this.pivot.x, -this.pivot.y, -this.pivot.z));
    this.world[0].multiplyMatrices(this.root, this.local[0]);
    return q;
  }

  /** Pose one finger's chain. `c`: curl (1 relaxed, 0 flat on the glass, <0 bent back).
   *  For the thumb, `swing` adds to its sweep toward the glass. */
  #chain(f, c, swing, pose) {
    const ch = FINGERS[f];
    const spread = pose.spread[f] * SPREAD_RANGE[f] * this.spreadSign[f];
    const arch = pose.arch[f];
    const flat = this.flat[f];
    // shared curl -> base angle: 1 = bind (relaxed), 0 = flat, beyond either end keeps going
    const base = c >= 0 ? flat * Math.max(0, 1 - c) - 0.35 * Math.max(0, c - 1) : flat - 0.45 * c;
    for (let o = 0; o < ch.length; o++) {
      const j = ch[o];
      const r = this.#m.identity();
      if (f === 0) {
        if (o === 0) {
          // thumb: swings toward the glass about thumbLift (positive = toward); `swing` is free
          r.makeRotationAxis(this.thumbLift, -base + swing)
            .multiply(this.#m2.makeRotationAxis(Y, spread))
            .multiply(this.#m3.makeRotationAxis(X, -0.15 * Math.max(0, c)));
        } else if (o === 1) r.makeRotationAxis(X, -0.3 * c);
        else if (o === 2) r.makeRotationAxis(X, c >= 0 ? -0.5 * c : -0.8 * c);
      } else {
        if (o === 0) r.makeRotationAxis(X, -pose.cup * CUP[f]);
        else if (o === 1) r.makeRotationAxis(Y, spread).multiply(this.#m2.makeRotationAxis(X, base + 0.6 * arch));
        else if (o === 2) r.makeRotationAxis(X, (c >= 0 ? -0.62 * c : -0.05 * c) - 0.95 * arch);
        else if (o === 3) r.makeRotationAxis(X, (c >= 0 ? -0.3 * c : -0.95 * c) - 0.3 * arch);
      }
      this.world[j].multiplyMatrices(this.world[PARENT[j]], this.local[j]).multiply(r);
    }
  }

  /** How far a finger's last segments are through the glass (cm, >0 = through). */
  #fingerPen(f) {
    let m = -Infinity;
    for (const i of this.fingerPads[f]) {
      const p = this.pads[i];
      m = Math.max(m, this.#v.copy(p.local).applyMatrix4(this.world[p.joint]).z);
    }
    return m;
  }

  #tipPen(f) {
    let m = -Infinity;
    for (const i of this.tipPads[f]) {
      const p = this.pads[i];
      m = Math.max(m, this.#v.copy(p.local).applyMatrix4(this.world[p.joint]).z);
    }
    return m;
  }

  /** Pose the whole hand; resolves finger/glass contact and returns contact info. */
  solve(pose) {
    const q = this.#placeRoot(pose);
    const contact = this.contact;
    for (let f = 0; f < 5; f++) {
      const thumb = f === 0;
      const want = thumb ? pose.thumb ?? 0 : pose.curl[f];
      // the free parameter (finger curl, or the thumb's sweep toward the glass) only searched
      // near where it is: penetration isn't monotonic over the whole range (a finger curled far
      // enough turns its pad away again), and a global search flips between solutions
      const lo = thumb ? -1.0 : -0.45;
      const hi = thumb ? 0.8 : 1.3;
      const pen = (k) => {
        if (thumb) this.#chain(0, pose.curl[0], k, pose);
        else this.#chain(f, k, 0, pose);
        return this.#fingerPen(f);
      };
      const STEP = 0.05;
      // walk from `from` toward `to` until pen crosses `target`; bisect inside that step
      const cross = (from, to, target, above) => {
        const dir = Math.sign(to - from) || 1;
        let a = from;
        for (let s = 1; ; s++) {
          const b = dir > 0 ? Math.min(to, from + s * STEP) : Math.max(to, from - s * STEP);
          if (above ? pen(b) > target : pen(b) <= target) {
            let x = a, y = b;
            for (let i = 0; i < 8; i++) {
              const mid = (x + y) / 2;
              if (above ? pen(mid) > target : pen(mid) <= target) y = mid;
              else x = mid;
            }
            return y;
          }
          a = b;
          if (b === to) return null;
        }
      };
      const allow = pose.allow;
      let k = Math.min(hi, Math.max(lo, want));
      // through the glass: back off (uncurl / swing away) to the first pose that clears it
      if (pen(k) > allow) k = cross(k, lo, allow + 0.001, false) ?? lo;
      let use = k;
      const reach = Math.min(1, Math.max(0, pose.reach[f]));
      if (reach > 0 && k < hi) {
        // seeking the glass: curl toward the first pose that touches it, if within reach;
        // fade the seek out smoothly as the glass gets out of reach (no jump to full curl)
        const span = Math.min(hi, k + 0.9);
        const touch = cross(k, span, allow, true);
        if (touch !== null) use = k + (touch - k) * reach;
        else {
          const gap = allow - pen(span);
          use = k + (span - k) * reach * Math.max(0, 1 - gap / 1.5) * 0.5;
        }
      }
      // safety net: no joint may jump in one tick, whatever the solver says. Letting go of the
      // glass, a finger the glass had held back relaxes slowly instead of chasing the glass:
      // it leaves with the hand rather than staying stuck to the glass while the palm pulls away
      const last = this.#solved[f];
      const toward = !pose.release ? 0.06 : contact.minDist < 1 ? 0 : RELAX;
      if (Number.isFinite(last)) use = Math.min(last + toward, Math.max(last - 0.06, use));
      this.#solved[f] = use;
      pen(use);
      if (thumb) {
        this.curlOut[0] = pose.curl[0];
        contact.held[0] = use;
      } else {
        this.curlOut[f] = use;
        contact.held[f] = Math.max(0, want - use);
      }
    }

    // forearm: leaves the wrist going down and back into the room
    const wrist = this.#v.setFromMatrixPosition(this.world[0]).clone();
    // the forearm follows the hand's roll, except when only the wrist turns (a wave)
    const rollOnly = new Quaternion().setFromAxisAngle(Z, pose.armRoll ?? pose.roll);
    const along = new Vector3(0.24, -0.74, -0.6).normalize().applyQuaternion(rollOnly);
    const handDown = new Vector3(0, -1, 0).applyQuaternion(q);
    const b = this.bend;
    b.pivot.copy(wrist);
    b.axis.crossVectors(handDown, along);
    const s = b.axis.length();
    b.angle = Math.atan2(s, handDown.dot(along));
    if (s > 1e-6) b.axis.multiplyScalar(1 / s);
    else b.axis.set(1, 0, 0);
    const ax = new Vector3(1, 0, 0).applyQuaternion(q);
    ax.addScaledVector(along, -ax.dot(along)).normalize();
    const ay = new Vector3().crossVectors(along, ax);
    this.arm.makeBasis(ax, ay, along).setPosition(wrist);
    this.arm.scale(new Vector3(pose.scale, pose.scale, pose.scale));

    // contact readout
    let palmPads = 0, palmOn = 0, on = 0, nearest = -Infinity;
    const tips = [false, false, false, false, false];
    this.pads.forEach((pad, i) => {
      const w = this.padWorld[i].copy(pad.local).applyMatrix4(this.world[pad.joint]);
      if (pad.blend > 0) w.sub(b.pivot).applyAxisAngle(b.axis, b.angle * pad.blend).add(b.pivot);
      nearest = Math.max(nearest, w.z);
      const touching = w.z > -0.06;
      if (touching) on++;
      if (pad.palm) {
        palmPads++;
        if (touching) palmOn++;
      }
      const f = FINGERS.findIndex((ch) => ch[ch.length - 2] === pad.joint);
      if (f >= 0 && touching) tips[f] = true;
    });
    contact.minDist = -nearest;
    contact.palm = palmPads ? palmOn / palmPads : 0;
    contact.tips = tips;
    contact.count = on;
    return contact;
  }
}

/** Is the hand pressed on firmly enough to start sliding the glass? */
export function pressedOn(c) {
  return c.tips.filter(Boolean).length >= 3 && c.palm >= 0.04 && c.minDist <= 0;
}

/** Does the glass move with the hand right now (finger pads / palm on it)? */
export function gripping(c) {
  return c.minDist <= 0.02 && (c.palm > 0.02 || c.tips.filter(Boolean).length >= 2);
}
