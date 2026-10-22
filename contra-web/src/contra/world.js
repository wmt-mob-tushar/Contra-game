// One-way floors per 8px column, water surfaces and pits (port of World.kt).
export const GRAV = 0.13;

export class World {
  constructor(level) { this.level = level; this.removed = new Set(); this.tmp = []; }

  colIndex(x) { return Math.min(Math.max(Math.trunc(x / 8), 0), this.level.cols.length - 1); }
  key(c, y) { return c * 1000000 + y; }

  /** Live floors in the column (reused array, like Kotlin). */
  floorsAt(x) {
    const c = this.colIndex(x); const tmp = this.tmp; tmp.length = 0;
    for (const f of this.level.cols[c].floors) if (!this.removed.has(this.key(c, f))) tmp.push(f);
    return tmp;
  }

  waterAt(x) { return this.level.cols[this.colIndex(x)].water; }

  /** First floor crossed while moving down from y0 to y1, ignoring floors at or above `ignore`. */
  landing(x, y0, y1, ignore = -Infinity) {
    let best = null;
    for (const f of this.floorsAt(x)) if (f >= y0 && f <= y1 && f > ignore && (best === null || f < best)) best = f;
    return best;
  }

  onFloor(x, y) { return this.floorsAt(x).some((f) => f === y); }

  somethingBelow(x, y) { return this.floorsAt(x).some((f) => f > y) || this.waterAt(x) != null; }

  removeFloor(x0, x1, y) {
    let c = Math.trunc(x0 / 8);
    const end = Math.ceil(x1 / 8);
    while (c < end) { this.removed.add(this.key(c, Math.trunc(y))); c++; }
  }
}
