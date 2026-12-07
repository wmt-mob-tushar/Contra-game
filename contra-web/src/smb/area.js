// Super Mario Bros. World 1-1 level data (port of SmbAssets.kt): level.json parsing, metatile ids, Area grid.

/** Axis-aligned box (port of Assets.kt Box). */
export class Box {
  constructor(x, y, w, h) { this.x = x; this.y = y; this.w = w; this.h = h; }
  overlaps(o) { return this.x < o.x + o.w && o.x < this.x + this.w && this.y < o.y + o.h && o.y < this.y + this.h; }
}

/** Metatile ids used by the original game's block buffer. */
export const Mt = {
  EMPTY: 0,
  BRICK: 0x51,
  BRICK_WALL: 0x52,
  GROUND: 0x54,
  BRICK_STAR: 0x57,
  BRICK_COINS: 0x58,
  HIDDEN_1UP: 0x60,
  HARD: 0x61,
  Q_COIN: 0xc0,
  Q_POWER: 0xc1,
  COIN: 0xc2,
  USED: 0xc4,
  POLE_TOP: 0x24,
  POLE: 0x25,
  solid(id) {
    return id !== Mt.EMPTY && id !== Mt.COIN && id !== 0xc3 && id !== Mt.POLE_TOP && id !== Mt.POLE && id !== Mt.HIDDEN_1UP && id !== 0x5f;
  },
  isBrick(id) { return id === Mt.BRICK || id === Mt.BRICK_STAR || id === Mt.BRICK_COINS; },
};

function cols(a) {
  return a.map((c) => { const out = new Array(13); for (let r = 0; r < 13; r++) out[r] = r < c.length ? (c[r] | 0) : 0; return out; });
}

/** Parsed level.json (same fields SmbAssets.kt exposes). */
export function parseLevel(j) {
  return {
    worldCols: cols(j.cols),
    bonusCols: cols(j.bonus.cols),
    enemies: j.enemies.map((o) => ({ type: String(o.t), x: +o.x, y: +o.y })),
    flagCol: j.flagCol | 0,
    castleDoorX: +j.castleDoorX,
    warpCol: j.warpCol | 0,
    exitCol: j.exitCol | 0,
  };
}

/** Kotlin Math.floorDiv(x.toInt(), 16): truncate toward zero first, then floor-divide. */
const fdiv16 = (v) => Math.floor(Math.trunc(v) / 16);

/** One playable area (overworld or the underground coin room) with its own mutable block grid. */
export class Area {
  /**
   * @param id      0 overworld, 1 bonus room
   * @param key     Phaser texture key of the background image (Kotlin: bmp)
   * @param width   background width in px (Kotlin: bmp.width)
   * @param src     column arrays (13 rows each)
   * @param sky     0xRRGGBB
   */
  constructor(id, key, width, src, sky) {
    this.id = id; this.key = key; this.width = width; this.sky = sky;
    this.cols = src.length;
    this.grid = src.map((c) => c.slice());
  }
  get pxWidth() { return this.width; }

  tile(c, r) {
    if (c < 0) return Mt.GROUND;
    if (c >= this.cols || r < 0 || r >= 13) return Mt.EMPTY;
    return this.grid[c][r];
  }
  set(c, r, v) { if (c >= 0 && c < this.cols && r >= 0 && r < 13) this.grid[c][r] = v; }

  col(x) { return fdiv16(x); }
  row(y) { return Math.floor((Math.trunc(y) - 32) / 16); }
  solidAt(x, y) { return Mt.solid(this.tile(this.col(x), this.row(y))); }
  tileTop(r) { return 32 + r * 16; }
}
