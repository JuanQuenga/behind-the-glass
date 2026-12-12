// The hand's behaviour: a small state machine driving critically damped springs.
//   greet (first load: emerges from the fog and waves) -> retreat -> lurk
//   lurk -> reach -> (hesitate) -> touch -> push -> hold -> (lift -> reach ... | retreat -> lurk)
// plus idle "peeks" when nothing is asked of it. The page (scroll, in cm of glass) moves only
// while the hand's pads grip the glass during a push.
import { gripping, pressedOn, restPose } from './rig.js';

export const DEFAULTS = {
  lurk: 7, // cm behind the glass when idle
  press: 0.3, // cm pressed into the glass
  scale: 1,
  follow: 0.1, // s, lag of the hand following its aim
  hesitate: 0.15,
  fingerLag: 0.35,
  tremor: 0.6,
  leave: 1.6, // s before it lets go
  splay: 0.7,
  presence: 0.6, // idle visits
  slip: 0.04, // fraction the skin slides over the glass instead of carrying it
  arch: 0.45, // fingers arched so the tips land first
  speed: 55, // cm/s
  snap: 1, // how hard the stroke eases into the seam
  stroke: 1.15, // longest single stroke, in screens
};

const STEP = 1 / 120;
const PITCH_PRESSED = 0.06;
const LAND_ORDER = [0.95, 0.35, 0, 0.55, 0.8]; // middle finger first, thumb last
const HISTORY = 240;
const WAVE_HZ = 2.3;
const WAVE_ANGLE = 0.24; // rad each way
const WAVE_PIVOT = 6;
const GLIDE_EASE = 2.5; // the glass slowing to a stop after a shove: 1 - (1-u)^k // cm below the palm: the hand turns at the wrist, the forearm stays put

/** critically damped spring toward `target` with rate `w` (1/s) */
function spring(s, target, w, dt) {
  const y = s.x - target;
  const a = Math.exp(-w * dt);
  const c = s.v + w * y;
  s.x = target + (y + c * dt) * a;
  s.v = (s.v - w * c * dt) * a;
}
const S = (x) => ({ x, v: 0 });

/** small deterministic RNG (so ?seed= reproduces a run) */
export function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** a few incommensurate sines: slow drift or fast tremor, roughly in -1..1 */
class Wobble {
  constructor(rand, fmin, fmax, n = 3) {
    this.f = Array.from({ length: n }, () => fmin + (fmax - fmin) * rand());
    this.p = Array.from({ length: n }, () => rand() * Math.PI * 2);
  }
  at(t) {
    let s = 0;
    for (let i = 0; i < this.f.length; i++) s += Math.sin(this.p[i] + 2 * Math.PI * this.f[i] * t);
    return (s / this.f.length) * 1.6;
  }
}

/** easing of a stroke: the normalised integral of u^2 (1-u)^k — starts gently, lands softly */
class StrokeProfile {
  table = new Float64Array(257);
  k = NaN;
  at(u, snap) {
    if (snap !== this.k) this.#build(snap);
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    const x = u * 256;
    const i = Math.floor(x);
    return this.table[i] + (this.table[i + 1] - this.table[i]) * (x - i);
  }
  #build(snap) {
    this.k = snap;
    const k = 2 / Math.max(0.2, snap);
    const N = 4096;
    const acc = new Float64Array(N + 1);
    for (let i = 1; i <= N; i++) {
      const u = (i - 0.5) / N;
      acc[i] = acc[i - 1] + u * u * (1 - u) ** k;
    }
    for (let i = 0; i <= 256; i++) this.table[i] = acc[i * 16] / acc[N];
    this.table[256] = 1;
  }
}

export class HandMotion {
  pose = restPose();
  scroll = 0; // cm of glass moved (positive = further down the page)
  intent = 0; // where the scroll is headed (always a whole number of panes)
  phase = 'lurk';
  t = 0;
  moving = false;
  view = { w: 60, h: 36 };
  send = null; // the move in progress: { dir, left (strokes) }
  pending = 0; // at most one queued input
  scrollV = 0; // cm/s the glass is moving
  counts = { taken: 0, queued: 0, dropped: 0, merged: 0, sections: 0, strokes: 0, jumps: 0, follows: 0 };

  #acc = 0;
  #since = 0;
  #wait = 0;
  #aim = { x: 0, y: 0 };
  #notice = Infinity;
  #landed = -Infinity;
  #nextPeek = 6;
  #peekTouch = false;
  #regrip = false;
  #plant = { x: 0, roll: 0.2 }; // where the hand sat on the glass when the stroke began
  #stroke = null;
  #pushV = 0;
  #told = [];
  #landOrder = LAND_ORDER.slice();
  #profile = new StrokeProfile();
  #wave = { on: 0, amt: S(0), phase: 0, until: 0 };
  #lastScroll = 0;
  #goto = null; // a queued jump to a pane (menu)
  #glide = null; // the glass sliding on its own after a shove: { from, R, T, u }
  #follow = null; // the hand riding the glass with the scroll input (fast scrolling)

  /** `greet`: start deep in the fog, come up to the glass and wave, then settle back. */
  constructor(rig, settings = {}, seed = 1, { greet = false } = {}) {
    this.rig = rig;
    this.settings = { ...DEFAULTS, ...settings };
    this.rand = rng(seed);
    const r = this.rand;
    this.wob = {
      x: new Wobble(r, 0.03, 0.09), y: new Wobble(r, 0.025, 0.08), dist: new Wobble(r, 0.12, 0.3),
      roll: new Wobble(r, 0.04, 0.12), pitch: new Wobble(r, 0.05, 0.15), yaw: new Wobble(r, 0.05, 0.13),
    };
    this.fingerWob = [0, 1, 2, 3, 4].map(() => new Wobble(r, 0.06, 0.22));
    // slow, small unsteadiness (a fast tremor reads as shaking, and aliases at low frame rates)
    this.tremorWob = Array.from({ length: 10 }, () => new Wobble(r, 3.5, 6.5, 3));
    const home = this.#home();
    this.x = S(home.x);
    this.y = S(home.y);
    this.dist = S(this.settings.lurk);
    this.pitch = S(0.12);
    this.roll = S(0.2);
    this.yaw = S(0);
    this.thumb = S(0);
    this.curl = [1, 1, 1, 1, 1].map(S);
    this.spread = [0.3, 0.3, 0.3, 0.3, 0.3].map(S);
    this.arch = [0, 0, 0, 0, 0].map(S);
    this.seek = [0, 0, 0, 0, 0].map(S);
    this.#nextPeek = this.#peekDelay();
    if (greet) {
      this.phase = 'greet';
      this.dist.x = 24; // starts lost in the fog
      this.#wait = 0.2;
    } else {
      // settle the idle distance before the first frame (no jump back on load)
      this.#solve(0);
      this.dist.x = this.#clear(this.settings.lurk * (0.95 - 0.25 * this.settings.presence));
    }
    this.#solve(0);
  }

  /** The visible glass in cm. Keeps the scroll a whole number of panes when the pane size changes. */
  setView(w, h) {
    const old = this.view.h;
    this.view.w = w;
    this.view.h = h;
    if (old > 0 && h > 0 && Math.abs(h - old) > 1e-9) {
      const k = h / old;
      this.scroll *= k;
      this.intent *= k;
      this.#lastScroll *= k;
      if (this.#glide) {
        this.#glide.from *= k;
        this.#glide.R *= k;
      }
      const f = this.#follow;
      if (f) {
        f.target *= k;
        f.gs.x *= k;
        f.anchorScroll *= k;
      }
    }
  }

  get section() {
    return Math.round(this.scroll / this.view.h);
  }
  get busy() {
    return this.send !== null || this.#glide !== null || this.#follow !== null || this.#goto !== null;
  }
  get following() {
    return this.#follow !== null;
  }
  /** the pane the glass is at, or on its way to */
  get destination() {
    return Math.round((this.busy ? this.intent : this.scroll) / this.view.h);
  }
  get contact() {
    return this.rig.contact;
  }

  /** One input: +1 next pane, -1 previous. Returns 'taken' | 'merged' | 'queued' | 'dropped'. */
  request(dir) {
    if (!dir || !Number.isFinite(dir)) return 'dropped';
    dir = Math.sign(dir);
    if (this.#follow) {
      this.counts.dropped++;
      return 'dropped';
    }
    const s = this.send;
    // (turning round once the fingers are landing would start the stroke from the wrong side)
    if (s && !s.moved && !s.flick && !this.#goto && (dir === s.dir || this.phase !== 'touch')) {
      // the hand hasn't got the glass moving yet: a second click of the wheel in the same
      // direction is the same request (people click again when nothing seems to happen),
      // and one the other way just turns it round
      this.counts.merged++;
      if (dir !== s.dir) {
        this.intent = (Math.round(this.scroll / this.view.h) + dir) * this.view.h;
        s.dir = dir;
      }
      return 'merged';
    }
    if (this.busy) {
      if (this.pending === 0) {
        this.pending = dir;
        this.counts.queued++;
        return 'queued';
      }
      this.counts.dropped++;
      return 'dropped';
    }
    this.#begin(dir);
    this.counts.taken++;
    return 'taken';
  }

  /** Go to pane `n` however far it is: one shove, then the glass glides the rest of the way. */
  goTo(n) {
    n = Math.round(n);
    if (!Number.isFinite(n)) return 'dropped';
    if (this.busy) {
      if (this.#follow) return 'dropped';
      this.#goto = n;
      this.pending = 0;
      return 'queued';
    }
    return this.#beginGoto(n);
  }

  /** Fast scrolling: the glass follows the input directly (`cm`, + = further down) and the
   *  hand rides on it. `auto`: let go by itself once the input goes quiet (wheels have no end). */
  drag(cm, auto = true) {
    if (!Number.isFinite(cm)) return;
    if (!this.#follow) this.#beginFollow();
    const f = this.#follow;
    f.target += cm;
    f.quiet = this.t;
    f.auto = auto;
    if (f.settle) {
      f.settle = false;
      this.intent = this.scroll;
    }
    if (cm) f.dir = Math.sign(cm);
  }
  /** the input ended (finger lifted): land on a seam. `v` in cm/s of the input, if known */
  release(v = 0) {
    if (this.#follow && !this.#follow.settle) this.#settleFollow(v);
  }

  step(dt) {
    this.#acc += Math.min(dt, 0.25);
    while (this.#acc >= STEP) {
      this.#acc -= STEP;
      this.#tick(STEP);
    }
  }

  #home() {
    return { x: -0.05 * this.view.w, y: -0.06 * this.view.h };
  }
  #grip() {
    return Math.max(0.05, 1 - this.settings.slip);
  }
  #travelLeft() {
    return Math.abs(this.intent - this.scroll) / this.#grip();
  }
  #way() {
    const d = Math.sign(this.intent - this.scroll);
    return d === 0 ? (this.send ? this.send.dir : 1) : d;
  }
  /** where the next stroke starts and ends (hand y, cm) */
  #plan(dir) {
    const left = this.send ? this.send.left : 1;
    const travel = this.send?.flick ? this.#flickTravel() : this.#travelLeft() / Math.max(1, left);
    const y0 = -1.5 * this.settings.scale - (dir * travel) / 2;
    return { x0: this.#home().x + (dir > 0 ? 0.02 : -0.02) * this.view.w, y0, y1: y0 + dir * travel, travel };
  }

  #begin(dir) {
    const h = this.view.h;
    const at = Math.round(this.scroll / h);
    this.intent = (at + dir) * h;
    const longest = Math.max(0.2, this.settings.stroke) * h;
    this.send = { dir, left: Math.max(1, Math.ceil(this.#travelLeft() / longest - 1e-9)) };
    this.#setOff();
  }

  #beginGoto(n) {
    const k = n - this.section;
    if (!k) return 'dropped';
    this.counts.jumps++;
    if (Math.abs(k) === 1) {
      this.#begin(k);
      return 'taken';
    }
    this.intent = n * this.view.h;
    this.send = { dir: Math.sign(k), left: 1, flick: true };
    this.#setOff();
    return 'taken';
  }
  /** how far the hand carries the glass before letting it glide: half a pane at most */
  #flickTravel() {
    return Math.min(0.5 * this.view.h, Math.abs(this.intent - this.scroll) / this.#grip());
  }
  /** after a move: the queued jump, else the queued step, else back into the fog */
  #next() {
    if (this.#goto !== null) {
      const n = this.#goto;
      this.#goto = null;
      this.pending = 0;
      if (this.#beginGoto(n) === 'taken') return true;
    }
    if (this.pending) {
      const d = this.pending;
      this.pending = 0;
      this.#begin(d);
      return true;
    }
    return false;
  }

  #setOff() {
    this.#regrip = this.phase === 'push' || this.phase === 'hold' || this.phase === 'lift';
    if (this.phase === 'hold' || this.phase === 'push') this.#go('lift');
    else if (this.phase !== 'lift') this.#notice = this.t + 0.03 + 0.15 * this.settings.hesitate * (0.5 + this.rand());
  }

  #peekDelay() {
    const p = this.settings.presence;
    return p <= 0.02 ? Infinity : this.t + (4 + 9 * this.rand()) / (0.35 + p);
  }

  #go(phase) {
    this.phase = phase;
    this.#since = this.t;
  }

  /** distance to aim for: `gap` clear of the glass, measured from the nearest skin */
  #clear(gap) {
    return gap + Math.max(0, this.dist.x - this.rig.contact.minDist);
  }

  #tick(dt) {
    const st = this.settings;
    this.t += dt;
    const t = this.t;
    const c = this.rig.contact;
    const home = this.#home();
    const hes = st.hesitate;
    const followRate = 1 / Math.max(0.03, st.follow);
    const approachRate = 1 / (0.08 + 0.15 * hes);
    const inPhase = t - this.#since;

    // targets for this tick
    let tx = this.x.x, ty = this.y.x, tdist = st.lurk;
    let tpitch = 0.1, tyaw = 0, troll = 0.2;
    let fCurl = 1, fSpread = 0.3, fArch = 0, fReach = 0, tthumb = 0;
    let wx = 4, wy = 4, wdist = 3;
    let pushing = false;
    const yBefore = this.y.x;

    switch (this.phase) {
      case 'lurk':
      case 'retreat': {
        const p = st.presence;
        const leaving = this.phase === 'retreat';
        tx = home.x + 2.2 * this.wob.x.at(t);
        ty = home.y + 1.6 * this.wob.y.at(t);
        // the nearest skin keeps about `lurk` cm off the glass (closer when it's more present)
        tdist = this.#clear(st.lurk * (0.95 - 0.25 * p) + (leaving ? 0 : 1.2 * this.wob.dist.at(t)));
        // still touching: come straight off (a tilt here pins the fingertips to the glass
        // while the palm pulls away, and they read as coming loose from the hand)
        const touching = leaving && c.minDist < 0.5;
        tpitch = touching ? PITCH_PRESSED + 0.03 : 0.14 + 0.05 * this.wob.pitch.at(t);
        troll = 0.2 + 0.08 * this.wob.roll.at(t);
        tyaw = 0.1 * this.wob.yaw.at(t);
        fCurl = touching ? 0.3 : 0.6;
        fSpread = 0.3;
        wx = wy = leaving ? 1.6 : 1.2;
        // leaves the glass a little more unhurried than it came to it
        wdist = leaving ? 0.6 * approachRate : 1.3;
        if (this.send) {
          if (!Number.isFinite(this.#notice)) this.#notice = t + 0.03 + 0.15 * hes * (0.5 + this.rand());
          if (t >= this.#notice) this.#beginReach();
        } else if (leaving) {
          if (this.dist.x > tdist - 1) {
            this.#go('lurk');
            this.#nextPeek = this.#peekDelay();
          }
        } else if (t >= this.#nextPeek) {
          // nothing asked: drift up to the glass for a look (sometimes a brief touch)
          this.#go('peek');
          this.#peekTouch = this.rand() < 0.35 + 0.45 * p;
          this.#aim = { x: home.x + (this.rand() - 0.5) * 0.25 * this.view.w, y: home.y + (this.rand() - 0.4) * 0.2 * this.view.h };
          this.#wait = t + 1.2 + 1.6 * this.rand();
        }
        break;
      }
      case 'greet': {
        // drift up from the fog, open hand facing the glass, a little right of centre
        const w = this.#wave;
        tx = home.x + 0.07 * this.view.w;
        ty = home.y + 0.05 * this.view.h;
        // palm ~3 cm off, fingertips tipped toward the glass so the open fingers read through the
        // frost; thumb opened out beside the palm instead of poking forward
        tdist = t < this.#wait ? 24 : Math.max(3.2, this.#clear(0.5));
        tpitch = 0.17;
        tthumb = -0.55;
        troll = 0.1;
        fCurl = 0.12;
        fSpread = 1.15;
        wx = wy = 1.6;
        wdist = 2.7;
        if (this.send) {
          w.on = 0;
          this.#beginReach();
          break;
        }
        // start waving once it is close enough to read, ~4.5 swings, then sink back
        if (!w.until && t > this.#wait && Math.abs(this.dist.x - tdist) < 2) {
          w.on = 1;
          w.phase = 0;
          w.until = t + 4.5 / WAVE_HZ;
        }
        if (w.until && t >= w.until) w.on = 0;
        if ((w.until && t >= w.until + 0.45) || inPhase > 9) {
          w.on = 0;
          this.#go('retreat');
          this.#nextPeek = this.#peekDelay();
        }
        break;
      }
      case 'peek': {
        tx = this.#aim.x;
        ty = this.#aim.y;
        tdist = this.#peekTouch ? this.#clear(0.5) : this.#clear(1.4);
        tpitch = this.#peekTouch ? 0.3 : 0.22;
        fCurl = this.#peekTouch ? 0.55 : 0.8;
        fArch = this.#peekTouch ? 0.15 : 0;
        fReach = this.#peekTouch && inPhase > 0.6 ? 1 : 0;
        fSpread = 0.45 + 0.4 * st.splay * (c.tips.some(Boolean) ? 1 : 0);
        wx = wy = 2;
        wdist = 1 / (0.45 + 0.4 * hes);
        if (this.send) {
          this.#beginReach();
          break;
        }
        if ((Math.abs(this.dist.x - tdist) < 0.5 && t >= this.#wait) || inPhase > 9) {
          this.#go('retreat');
          this.#nextPeek = this.#peekDelay();
        }
        break;
      }
      case 'reach': {
        const plan = this.#plan(this.#way());
        this.#aim = { x: plan.x0, y: plan.y0 };
        tx = plan.x0;
        ty = plan.y0;
        const off = Math.hypot(this.x.x - plan.x0, this.y.x - plan.y0);
        tdist = this.#clear((this.#regrip ? 0.7 : 0.8) + Math.min(3, 0.15 * off));
        tpitch = 0.08;
        fCurl = 0.25;
        fArch = 0.08;
        fSpread = 0.55;
        // asked to move: it comes briskly (the retreat keeps its own, gentler pace)
        wx = wy = 1.5 * followRate;
        wdist = 1.6 * approachRate;
        if ((off < 3 && c.minDist < 2.2) || inPhase > 3) {
          if (this.rand() < hes * (this.#regrip ? 0.15 : 0.3)) {
            this.#go('hesitate');
            this.#wait = t + (0.2 + 0.9 * this.rand()) * hes;
          } else this.#beginTouch();
        }
        break;
      }
      case 'hesitate':
        tx = this.#aim.x;
        ty = this.#aim.y;
        tdist = this.#clear(2 + 1.2 * hes);
        tpitch = 0.24;
        fCurl = 0.85;
        fSpread = 0.4;
        wx = wy = followRate;
        wdist = 3;
        if (t >= this.#wait) this.#beginTouch();
        break;
      case 'touch':
        tx = this.#aim.x;
        ty = this.#aim.y;
        tdist = -0.4 * st.press;
        tpitch = inPhase < 0.12 ? 0.14 : PITCH_PRESSED;
        fCurl = 0.35;
        fArch = st.arch;
        fReach = 1;
        fSpread = this.#landSpread();
        wx = wy = 6;
        wdist = inPhase < 0.08 ? 14 : 22;
        // pushes once the fingertips have a hold and the palm is nearly down (it settles as the
        // stroke eases in): waiting for the full press read as lag between input and motion
        if ((c.tips.filter(Boolean).length >= 3 && c.minDist <= 0 && this.dist.x < 0.8 && inPhase > 0.08) || inPhase > 3) this.#beginPush();
        break;
      case 'push': {
        const s = this.#stroke;
        const raw = s.u + dt / s.duration;
        s.over = Math.max(0, raw - 1) * s.duration; // the part of this tick after the stroke ends
        s.u = Math.min(1, raw);
        const y = s.y0 + (s.y1 - s.y0) * (s.flick ? s.u * s.u : this.#profile.at(s.u, s.snap));
        this.#pushV = (y - this.y.x) / dt;
        this.y.x = y;
        this.y.v = this.#pushV;
        ty = y;
        wy = 0;
        // the hand slides straight and keeps its angle: any swing or lean here carries on
        // after the glass stops and then unwinds while the palm is still on it
        tx = this.#plant.x;
        troll = this.#plant.roll;
        tdist = -0.4 * st.press;
        tpitch = PITCH_PRESSED - 0.02 * s.dir;
        fCurl = 0.3;
        fArch = st.arch;
        fReach = 1;
        fSpread = this.#landSpread();
        wx = 6;
        wdist = 9;
        pushing = true;
        break;
      }
      case 'hold':
        tx = this.x.x;
        ty = this.y.x;
        troll = this.#plant.roll;
        tdist = -0.4 * st.press * 0.85;
        tpitch = PITCH_PRESSED;
        fCurl = 0.3;
        fArch = st.arch;
        fReach = 1;
        fSpread = this.#landSpread();
        wx = wy = 6;
        wdist = 4;
        if (t >= this.#wait && !this.#next()) this.#go('retreat');
        break;
      case 'follow': {
        const f = this.#follow;
        const h = this.view.h;
        const cy = -1.5 * st.scale;
        // the glass follows the input once the hand has hold of it
        if (f.sub !== 'arrive' || inPhase > 0.3) {
          spring(f.gs, f.target, 22, dt);
          this.scroll = f.gs.x;
          this.moving = Math.abs(f.gs.v) > 1e-3;
        }
        tx = f.x;
        troll = this.#plant.roll;
        tpitch = PITCH_PRESSED;
        tdist = -0.4 * st.press;
        fCurl = 0.3;
        fArch = st.arch;
        fReach = 1;
        fSpread = this.#landSpread();
        wx = 8;
        wdist = 20;
        if (f.sub === 'arrive') {
          // straight onto the glass, fast: it should feel like the hand was waiting for this
          ty = f.y0;
          wy = 12;
          tpitch = inPhase < 0.08 ? 0.12 : PITCH_PRESSED;
          if ((pressedOn(c) && inPhase > 0.06) || inPhase > 0.3) this.#anchorFollow();
        } else if (f.sub === 'on') {
          // the palm rides on the glass
          const y = f.anchorY + (this.scroll - f.anchorScroll);
          this.y.x = y;
          this.y.v = f.gs.v;
          ty = y;
          wy = 0;
          pushing = true;
          if (Math.abs(y - cy) > 0.3 * h && !f.settle) {
            // run out of reach: hop back and take a fresh hold (the glass keeps sliding meanwhile)
            f.sub = 'hop';
            f.hopTo = cy - Math.sign(y - cy) * 0.2 * h;
            f.hopAt = t;
          }
        } else {
          const lifted = c.minDist > 0.25;
          const far = Math.abs(this.y.x - f.hopTo) > 1.2;
          tdist = far ? this.#clear(0.7) : -0.4 * st.press;
          ty = lifted || t - f.hopAt > 0.15 ? f.hopTo : this.y.x;
          wy = 16;
          wdist = 26;
          fReach = far ? 0 : 1;
          if ((!far && pressedOn(c)) || t - f.hopAt > 0.6) this.#anchorFollow();
        }
        if (f.auto && !f.settle && t - f.quiet > 0.2) this.#settleFollow(0);
        if (f.settle && Math.abs(this.scroll - f.target) < 0.02 && Math.abs(f.gs.v) < 3) this.#endFollow();
        break;
      }
      case 'lift':
        tx = this.x.x;
        ty = this.y.x;
        tdist = this.#clear(0.8);
        // straight off the glass first (see retreat), then the tilt for what comes next
        tpitch = c.minDist < 0.5 ? PITCH_PRESSED + 0.03 : this.send ? 0.12 : 0.26;
        fCurl = this.send ? 0.1 : 0.3;
        fArch = this.send ? 0 : 0.1;
        fSpread = 0.45;
        wx = wy = 2;
        wdist = 1 / (0.05 + (0.04 * st.leave) / 1.6);
        if (c.minDist > (this.send ? 0.6 : 0.3) || inPhase > 2) {
          this.#regrip = true;
          this.#go(this.send ? 'reach' : 'retreat');
        }
        break;
    }

    // fingers follow the "told" targets, each with its own delay (they land one by one)
    this.#told.push({ t, curl: fCurl, spread: fSpread, arch: fArch, reach: fReach });
    if (this.#told.length > HISTORY) this.#told.shift();
    const lag = st.fingerLag;
    const v = pushing && this.#stroke ? this.#pushV : this.y.v;
    const idle = this.phase === 'lurk' || this.phase === 'retreat';
    const letGo = this.phase === 'lift' || this.phase === 'retreat';
    for (let f = 0; f < 5; f++) {
      const order = this.#landOrder[f];
      const told = this.#heard(t - lag * 0.32 * order);
      const rate = 1 / (0.07 + lag * (0.05 + 0.1 * order));
      const drift = idle ? 0.35 * this.fingerWob[f].at(t) : 0;
      // fingers trail a little against the slide
      const drag = Math.max(-0.5, Math.min(0.5, -0.012 * lag * v * Math.cos(this.roll.x)));
      spring(this.curl[f], (f === 0 ? 0.55 + 0.45 * told.curl : told.curl + drag) + drift, rate, dt);
      spring(this.spread[f], told.spread + 0.15 * drift, rate * 0.8, dt);
      spring(this.arch[f], told.arch, rate, dt);
      // leaving the glass, every finger lets go at once and quickly: released one by one,
      // the last ones stay stuck to the glass while the palm pulls back
      if (letGo) spring(this.seek[f], 0, 24 / (1 + 0.3 * order), dt);
      else spring(this.seek[f], told.reach, rate * 1.3, dt);
    }

    const wv = this.#wave;
    spring(wv.amt, wv.on, wv.on ? 7 : 4.5, dt);
    if (wv.amt.x > 1e-3) wv.phase += 2 * Math.PI * WAVE_HZ * dt;
    spring(this.x, tx, wx, dt);
    if (!pushing) spring(this.y, ty, wy, dt);
    spring(this.dist, tdist, wdist, dt);
    spring(this.pitch, tpitch, 3.2, dt);
    spring(this.thumb, tthumb, 3, dt);
    spring(this.roll, troll, 2.2, dt);
    spring(this.yaw, tyaw, 2.2, dt);

    this.moving = false;
    this.#solve(t);

    if (pushing && this.#stroke) {
      const s = this.#stroke;
      // the glass goes only where the skin holds it
      if (gripping(this.rig.contact)) {
        const dy = (this.y.x - yBefore) * s.grip;
        if (dy !== 0) {
          this.scroll += dy;
          this.moving = true;
          this.send.moved = true;
        }
      }
      if (s.u >= 1) this.#endPush();
    }

    const g = this.#glide;
    if (g && g.fresh) g.fresh = false; // let go this tick: the stroke already moved the glass
    else if (g) {
      g.u = Math.min(1, g.u + dt / g.T);
      this.scroll = g.from + g.R * (1 - (1 - g.u) ** GLIDE_EASE);
      this.moving = true;
      if (g.u >= 1) {
        this.scroll = this.intent;
        this.#glide = null;
        this.counts.sections++;
        this.#next();
      }
    }
    this.scrollV = (this.scroll - this.#lastScroll) / dt;
    this.#lastScroll = this.scroll;
  }

  #beginReach() {
    this.#go('reach');
    this.#notice = Infinity;
    this.#landOrder = LAND_ORDER.map((o) => Math.max(0, o + (this.rand() - 0.5) * 0.3));
  }

  #beginTouch() {
    this.#go('touch');
    this.#landed = this.t;
  }

  #beginPush() {
    const dir = this.#way();
    const y0 = this.y.x;
    this.#plant = { x: this.x.x, roll: this.roll.x };
    if (this.send.flick) {
      // a shove: speeds up the whole stroke and lets go at full speed, so the glass glides on
      // and slows to a stop exactly on the pane (its speed at release matches the glide's)
      const travel = this.#flickTravel();
      const rest = Math.abs(this.intent - this.scroll) - travel * this.#grip();
      const T = Math.min(1.5, Math.max(0.55, 0.45 + (0.16 * rest) / this.view.h));
      const vEnd = (GLIDE_EASE * Math.max(0, rest)) / T / this.#grip();
      this.#stroke = { y0, y1: y0 + dir * travel, x0: this.x.x, dir, duration: Math.max(0.09, (2 * travel) / Math.max(1, vEnd)), u: 0, grip: this.#grip(), flick: true, T };
      this.counts.strokes++;
      this.#go('push');
      return;
    }
    const travel = this.#travelLeft() / Math.max(1, this.send.left);
    this.#stroke = {
      y0,
      y1: y0 + dir * travel,
      x0: this.x.x,
      dir,
      duration: 0.18 + travel / Math.max(5, this.settings.speed),
      u: 0,
      grip: this.#grip(),
      snap: this.settings.snap,
    };
    this.counts.strokes++;
    this.#go('push');
  }

  #endPush() {
    const send = this.send;
    if (send.flick) {
      // let go mid-slide: the glass glides on to the pane by itself
      const s = this.#stroke;
      const R = this.intent - this.scroll;
      if (Math.abs(R) > 1e-6) {
        // the glide takes over mid-tick, so the glass doesn't stall for a frame at the hand-off
        const g = (this.#glide = { from: this.scroll, R, T: s.T, u: Math.min(1, s.over / s.T), fresh: true });
        this.scroll = g.from + R * (1 - (1 - g.u) ** GLIDE_EASE);
      } else this.scroll = this.intent;
      this.#stroke = null;
      this.#pushV = 0;
      this.y.v *= 0.25; // a short follow-through, not a throw
      this.send = null;
      this.#go('lift');
      return;
    }
    send.left--;
    this.#stroke = null;
    this.#pushV = 0;
    const remaining = this.intent - this.scroll;
    const held = gripping(this.rig.contact);
    // land exactly on the seam (float error only — the stroke was planned to end there)
    if (send.left <= 0 && Math.abs(remaining) < 1e-3 && held) this.scroll = this.intent;
    if (Math.abs(this.intent - this.scroll) < 1e-6) {
      this.scroll = this.intent;
      this.send = null;
      this.counts.sections++;
      this.#go('hold');
      this.#wait = this.t + 0.25 * this.settings.leave;
      return;
    }
    // it slipped or lost grip: one more short stroke from where it is, or lift and re-grip
    if (send.left <= 0) {
      send.left = 1;
      if (held && Math.abs(remaining) < 0.5 * this.view.h) {
        this.#beginPush();
        return;
      }
    }
    this.#go('lift');
  }

  #beginFollow() {
    const h = this.view.h;
    const onGlass = this.phase === 'push' || this.phase === 'hold' || (this.phase === 'touch' && pressedOn(this.rig.contact));
    // a step that hasn't moved the glass yet doesn't count: the input itself says how far
    const target = this.send?.moved ? this.intent : this.scroll;
    this.send = null;
    this.pending = 0;
    this.#goto = null;
    this.#glide = null;
    this.#stroke = null;
    this.#pushV = 0;
    this.#wave.on = 0;
    this.counts.follows++;
    const dir = Math.sign(target - this.scroll) || 1;
    this.#follow = {
      target,
      gs: { x: this.scroll, v: this.scrollV },
      sub: 'arrive',
      x: this.#home().x + 0.02 * this.view.w,
      y0: -1.5 * this.settings.scale - dir * 0.15 * h,
      anchorY: 0,
      anchorScroll: 0,
      hopTo: 0,
      hopAt: 0,
      quiet: this.t,
      auto: true,
      settle: false,
      dir,
    };
    this.#go('follow');
    this.#landed = this.t;
    if (onGlass) this.#anchorFollow();
  }
  #anchorFollow() {
    const f = this.#follow;
    f.sub = 'on';
    f.anchorY = this.y.x;
    f.anchorScroll = this.scroll;
    this.#plant = { x: this.x.x, roll: this.roll.x };
  }
  #settleFollow(v) {
    const f = this.#follow;
    const h = this.view.h;
    const pos = f.target / h;
    // the seam it was heading for, unless it barely crossed one
    const d = Math.abs(v) > 15 ? Math.sign(v) : f.dir;
    // a wheel always gets somewhere (a few notches are a small fraction of a pane); a finger
    // that barely crossed a seam goes back
    const back = f.auto ? 0.02 : 0.2;
    const n = d > 0 ? Math.ceil(pos - back) : Math.floor(pos + back);
    f.target = n * h;
    f.settle = true;
    this.intent = f.target;
  }
  #endFollow() {
    const f = this.#follow;
    this.scroll = this.intent = f.target;
    this.#follow = null;
    this.counts.sections++;
    if (f.sub === 'on') {
      this.#go('hold');
      this.#wait = this.t + 0.25 * this.settings.leave;
    } else this.#go('lift');
  }

  #landSpread() {
    const fresh = Math.exp(-(this.t - this.#landed) / 0.9);
    return 0.5 + this.settings.splay * (0.55 + 0.45 * fresh);
  }

  #heard(when) {
    const h = this.#told;
    for (let i = h.length - 1; i >= 0; i--) if (h[i].t <= when) return h[i];
    return h[0];
  }

  #solve(t) {
    const st = this.settings;
    const p = this.pose;
    const tr = st.tremor;
    const c = this.rig.contact;
    const flat = Math.min(1, Math.max(0, c.palm * 4)); // a palm on the glass doesn't shake
    const w = (i) => this.tremorWob[i].at(t);
    p.x = this.x.x + tr * 0.045 * w(0) * (1 - flat);
    p.y = this.y.x + tr * 0.045 * w(1) * (1 - flat);
    p.dist = this.dist.x + tr * 0.03 * w(2);
    p.pitch = this.pitch.x + tr * 0.004 * w(3);
    p.roll = this.roll.x + tr * 0.005 * w(4) * (1 - flat);
    p.yaw = this.yaw.x + tr * 0.006 * w(5);
    p.scale = st.scale;
    for (let f = 0; f < 5; f++) {
      p.curl[f] = this.curl[f].x + tr * 0.01 * w(5 + f);
      p.spread[f] = Math.max(-0.3, this.spread[f].x);
      p.arch[f] = this.arch[f].x;
      p.reach[f] = Math.min(1, Math.max(0, this.seek[f].x));
    }
    p.armRoll = undefined;
    // the wave: rolls about a pivot below the palm, fingers trailing a little behind the swing
    const wv = this.#wave;
    const amt = Math.max(0, wv.amt.x);
    if (amt > 1e-4) {
      const a = amt * WAVE_ANGLE * Math.sin(wv.phase);
      const L = WAVE_PIVOT * st.scale;
      p.armRoll = p.roll;
      p.roll += a;
      p.x -= L * Math.sin(a);
      p.y += L * (Math.cos(a) - 1);
      for (let f = 1; f < 5; f++) p.curl[f] += amt * 0.12 * Math.sin(wv.phase - 0.7 - 0.25 * f);
    }
    p.thumb = this.thumb.x;
    p.release = this.phase === 'lift' || this.phase === 'retreat' || (this.phase === 'follow' && this.#follow.sub === 'hop');
    p.cup = Math.max(0, Math.min(1, this.dist.x / 3));
    p.allow = 0.08 + 0.55 * st.press;
    this.rig.solve(p);
  }
}
