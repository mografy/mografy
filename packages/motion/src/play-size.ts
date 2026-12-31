// How large a clip is drawn while it plays, when its full size takes too long.
//
// Only time tells what a size costs: a 3D layer or an effect on the graphics chip takes about as long small as large,
// while shapes drawn on the processor take as long as their area. So a larger size is tried after a moment of quick
// frames, and one that turns out too slow is left alone for a while, longer each time, or the picture would flicker.
const SIZES = [1, .75, .5, .35, .25];
/** Milliseconds: too long for a frame, far too long, and short enough to try a larger size. */
const SLOW = 20, STUCK = 60, EASY = 14;
/** Frames: how many quick ones come before a larger size, at first and at most, and how long that size is on trial. */
const WAIT = 15, MOST = 960, TRIAL = 45;

export class PlaySize {
  private at = -1; private slow = 0; private quick = 0; private wait = WAIT; private since = Infinity;
  /** The share of the full size to draw at. */
  get size(): number { return SIZES[Math.max(0, this.at)]!; }
  get known(): boolean { return this.at >= 0; }
  /** Before the first frame: draws small, twice, since the first drawing also loads what the graphics chip needs. */
  begin(paint: (size: number) => number): void { const s = SIZES.at(-1)!; paint(s); this.at = this.fits(paint(s), s); }
  /** A frame at the current size took `ms`. */
  took(ms: number): void {
    this.since++;
    if (this.since > TRIAL && this.since !== Infinity) { this.since = Infinity; this.wait = WAIT; }
    this.slow = ms > STUCK ? 2 : ms > SLOW ? this.slow + 1 : 0;
    this.quick = ms < EASY ? this.quick + 1 : Math.max(0, this.quick - 2);
    if (this.slow > 1 && this.at < SIZES.length - 1) {
      if (this.since <= TRIAL) this.wait = Math.min(MOST, this.wait * 4);
      this.at = Math.max(this.at + 1, this.fits(ms, this.size)); this.slow = this.quick = 0; this.since = Infinity;
    } else if (this.at > 0 && this.quick >= this.wait) { this.at--; this.quick = this.slow = this.since = 0; }
  }
  /** The largest size that is quick enough even if the time goes by the area. */
  private fits(ms: number, s: number): number { const i = SIZES.findIndex(k => ms * (k / s) ** 2 <= SLOW); return i < 0 ? SIZES.length - 1 : i; }
}
