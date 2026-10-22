// Collision for the stage: one-way floors per 8px column, water surfaces and pits,
// derived from the original background tiles.
export const GRAV = 0.13;

export class World {
  constructor(level) {
    this.level = level;
    this.cols = level.cols;
    this.width = level.width;
    this.removed = new Set();
  }
  colIndex(x) { return Math.max(0, Math.min(this.cols.length - 1, Math.floor(x / 8))); }
  floorsAt(x) {
    const c = this.colIndex(x);
    return this.cols[c].f.filter((y) => !this.removed.has(c + ':' + y));
  }
  waterAt(x) { return this.cols[this.colIndex(x)].w; }
  /** First floor crossed while moving down from y0 to y1, ignoring floors at or above `ignore`. */
  landing(x, y0, y1, ignore = -Infinity) {
    let best = null;
    for (const f of this.floorsAt(x)) if (f >= y0 && f <= y1 && f > ignore && (best === null || f < best)) best = f;
    return best;
  }
  onFloor(x, y) { return this.floorsAt(x).includes(y); }
  /** Is there anything (floor or water) below y at x? */
  somethingBelow(x, y) { return this.floorsAt(x).some((f) => f > y) || this.waterAt(x) !== null; }
  removeFloor(x0, x1, y) { for (let c = Math.floor(x0 / 8); c < Math.ceil(x1 / 8); c++) this.removed.add(c + ':' + y); }
}

export const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
