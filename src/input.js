// Turns raw input into single steps (+1 / -1).

/** Groups a stream of wheel events into gestures: one gesture -> one step.
 *  A new gesture starts after a quiet gap, on a change of direction, or when a decaying
 *  (inertial) stream suddenly picks up again — a second flick inside the first one's tail. */
export class WheelGestures {
  constructor({ gap = 160, min = 2 } = {}) {
    this.gap = gap;
    this.min = min;
    this.last = -Infinity;
    this.start = -Infinity;
    this.dir = 0;
    this.peak = 0;
    this.low = Infinity;
    this.count = 0;
  }

  /** returns +1 / -1 when an event begins a new gesture, else 0 */
  feed(time, delta) {
    const mag = Math.abs(delta);
    const dir = Math.sign(delta);
    const quiet = time - this.last > this.gap;
    this.last = time;
    if (mag < this.min && (quiet || this.dir === 0)) return 0;
    let fresh = quiet || this.dir === 0;
    if (!fresh && dir !== 0 && dir !== this.dir && mag >= 4) fresh = true;
    if (!fresh && time - this.start > 220 && this.low < this.peak / 3 && mag > Math.max(12, this.low * 2.5)) fresh = true;
    if (fresh) {
      this.dir = dir;
      this.start = time;
      this.peak = mag;
      this.low = mag;
      this.count++;
      return dir;
    }
    if (mag >= this.peak) {
      this.peak = mag;
      this.low = mag;
    } else this.low = Math.min(this.low, mag);
    return 0;
  }
}

export const SWIPE_PX = 36;

export const KEY_STEPS = { ArrowDown: 1, ArrowUp: -1, PageDown: 1, PageUp: -1, ' ': 1 };
