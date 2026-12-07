// Level data + atlas-derived measurements (port of Assets.kt).

/** Axis-aligned box. */
export class Box {
  constructor(x, y, w, h) { this.x = x; this.y = y; this.w = w; this.h = h; }
  overlaps(o) { return this.x < o.x + o.w && o.x < this.x + this.w && this.y < o.y + o.h && o.y < this.y + this.h; }
}

const spots = (arr) => arr.map((o) => ({ x: +o.x, y: +o.y, drop: o.drop ?? '' }));

/** Parse assets/level1.json into the same shape as Kotlin `Level`. */
export function parseLevel(j) {
  const cols = j.cols.map((c) => ({ floors: c.f.map((v) => v | 0), water: c.w == null ? null : c.w | 0 }));
  const bridges = j.bridges.map((o) => ({ x: +o.x, y: +o.y, segs: o.segs | 0, segW: +o.segW }));
  const capsules = j.capsules.map((o) => ({ trigger: +o.trigger, y: +o.y, drop: String(o.drop) }));
  const b = j.boss, core = b.core, sn = b.sniper;
  const boss = {
    x: +b.x, wall: +b.wall, core: new Box(+core.x, +core.y, +core.w, +core.h),
    cannons: spots(b.cannons), sniper: { x: +sn.x, y: +sn.y, drop: '' },
    cannonY: +b.cannonY, floorY: b.floorY == null ? 208 : +b.floorY,
  };
  return {
    width: j.width | 0, camEnd: +j.camEnd, cols, bridges,
    pillboxes: spots(j.pillboxes), guns: spots(j.guns), rocks: spots(j.rocks),
    snipers: spots(j.snipers), capsules, boss, startX: +j.start.x,
  };
}

/** Find the gun-barrel tip of every player pose straight from the sprite pixels. */
export function measureMuzzles(img, frames) {
  const muzzles = {};
  const cv = document.createElement('canvas');
  cv.width = img.width; cv.height = img.height;
  const c2 = cv.getContext('2d', { willReadFrequently: true });
  c2.drawImage(img, 0, 0);
  const data = c2.getImageData(0, 0, img.width, img.height).data;
  const W = img.width;
  for (const [name, f] of Object.entries(frames)) {
    if (!name.startsWith('p_')) continue;
    let best = -Infinity, bx = 0, by = 0;
    for (let y = 0; y < f.h; y++) for (let x = 0; x < f.w; x++) {
      if (data[((f.y + y) * W + (f.x + x)) * 4 + 3] < 128) continue;
      const lx = x - f.ax, ly = y - f.ay;
      let s;
      if (name === 'p_up' || name === 'p_swimup') s = -ly * 4 - Math.abs(lx);
      else if (name.startsWith('p_runup')) s = lx - ly;
      else if (name.startsWith('p_rundown')) s = lx + ly;
      else s = lx * 4 - Math.abs(ly + 20) * 0.01;
      if (s > best) { best = s; bx = lx; by = ly; }
    }
    muzzles[name] = [bx + 1, by + 1];
  }
  return muzzles;
}

/** Everything the game reads from the assets (Kotlin `Assets`). */
export function buildAssets(scene, contra) {
  const frames = contra.sheet.frames;
  const names = Object.keys(frames);
  let muzzles = {};
  try { muzzles = measureMuzzles(scene.textures.get(contra.atlasKey).getSourceImage(), frames); } catch (e) { console.warn('measureMuzzles failed', e); }
  return {
    level: parseLevel(contra.level),
    muzzles,
    runFireFrames: names.filter((n) => n.startsWith('p_runfire_')).length,
    rockFrames: names.filter((n) => n.startsWith('rock_')).length,
    stageKey: contra.stageKey, titleKey: contra.titleKey,
  };
}
