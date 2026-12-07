// Immediate-mode NES-style renderer on top of Phaser.
// Every frame the active game calls draw()/text()/rect()...; a pool of Phaser objects is reused
// and unused ones are hidden at the end of the frame. Coordinates are NES pixels (256x240).
export const NES_W = 256;
export const NES_H = 240;

/** Multiply tints (same values as the Android build). FLASH = white flash. */
export const Tint = {
  DARK: 0x52525c, PINK: 0xffb3b3, GREY: 0x808080, LIGHT_GREY: 0x999999, ORANGE: 0xfc9959, FLASH: 'flash',
};

/** Shared object pools for one Phaser scene. */
export class Renderer {
  constructor(scene) {
    this.scene = scene;
    this.images = []; this.rects = [];
    this.ni = 0; this.nr = 0; this.depth = 0;
  }
  begin() { this.ni = 0; this.nr = 0; this.depth = 0; }
  end() {
    for (let i = this.ni; i < this.images.length; i++) this.images[i].setVisible(false);
    for (let i = this.nr; i < this.rects.length; i++) this.rects[i].setVisible(false);
  }
  image(key, frame) {
    let im = this.images[this.ni];
    if (!im) { im = this.scene.add.image(0, 0, key, frame).setOrigin(0, 0); this.images.push(im); }
    this.ni++;
    if (im.texture.key !== key || (frame !== undefined && im.frame.name !== frame)) im.setTexture(key, frame);
    im.setVisible(true).setDepth(this.depth++).setAlpha(1).setFlip(false, false).clearTint().setScale(1, 1);
    im.isCropped = false; im.setCrop();
    return im;
  }
  rect(x, y, w, h, color, alpha) {
    let r = this.rects[this.nr];
    if (!r) { r = this.scene.add.rectangle(0, 0, 1, 1, 0).setOrigin(0, 0); this.rects.push(r); }
    this.nr++;
    r.setPosition(x, y).setSize(w, h).setFillStyle(color, alpha).setVisible(true).setDepth(this.depth++);
    return r;
  }
}

/** A sprite sheet: Phaser texture key + {name: {x,y,w,h,ax,ay}} (ax/ay = anchor inside the frame). */
export class Sheet {
  constructor(scene, key, json) {
    this.key = key; this.frames = json;
    const tex = scene.textures.get(key);
    for (const [n, f] of Object.entries(json)) if (!tex.has(n)) tex.add(n, 0, f.x, f.y, f.w, f.h);
  }
}

/**
 * Drawing API used by the games (same shape as the Android Gfx):
 *  clear(color) · stage(textureKey) · image(textureKey, x, y) · imageScaled(key, x, y, w, h)
 *  rect(x, y, w, h, color, alpha) · draw(name, x, y, {flip, vflip, tint, screen}) · text(s, x, y, tint)
 *  fade(v) · setClip(x, y, w, h) / clearClip() · has(name)
 *  camX, shakeX, shakeY: world camera and screen shake; fontPrefix: glyph frame prefix ("font_").
 */
export class Gfx {
  constructor(renderer, sheet) {
    this.r = renderer; this.sheet = sheet;
    this.camX = 0; this.shakeX = 0; this.shakeY = 0;
    this.fontPrefix = 'font_';
    this.clip = null;
  }
  has(name) { return name in this.sheet.frames; }
  clear(color = 0x000000) { this.r.rect(0, 0, NES_W, NES_H, color, 1); }
  /** Scrolling background: a wide level image placed at the camera position. */
  stage(key) {
    const tex = this.r.scene.textures.get(key).getSourceImage();
    const cx = Math.max(0, Math.min(Math.round(this.camX + this.shakeX), tex.width - NES_W));
    const im = this.r.image(key);
    im.setPosition(-cx, this.shakeY);
    im.setCrop(cx, 0, NES_W, NES_H);
  }
  image(key, x, y) { this.r.image(key).setPosition(x, y); }
  imageScaled(key, x, y, w, h) {
    const im = this.r.image(key); const src = im.frame;
    im.setPosition(x, y).setScale(w / src.width, h / src.height);
  }
  rect(x, y, w, h, color, alpha = 1) { this.r.rect(x, y, w, h, color, alpha); }

  draw(name, x, y, o = {}) {
    const f = this.sheet.frames[name]; if (!f) return;
    const ox = o.screen ? 0 : Math.round(this.camX) + this.shakeX;
    const oy = o.screen ? 0 : -this.shakeY;
    const left = (o.flip ? Math.round(x) - (f.w - f.ax) : Math.round(x) - f.ax) - ox;
    const top = (o.vflip ? Math.round(y) - (f.h - f.ay) : Math.round(y) - f.ay) - oy;
    if (left > NES_W || left + f.w < 0 || top > NES_H || top + f.h < 0) return;
    let cx = 0, cy = 0, cw = f.w, ch = f.h;
    if (this.clip) {
      const c = this.clip;
      const ix = Math.max(left, c.x), iy = Math.max(top, c.y);
      const ix2 = Math.min(left + f.w, c.x + c.w), iy2 = Math.min(top + f.h, c.y + c.h);
      if (ix2 <= ix || iy2 <= iy) return;
      cx = ix - left; cy = iy - top; cw = ix2 - ix; ch = iy2 - iy;
      if (o.flip) cx = f.w - cx - cw;
      if (o.vflip) cy = f.h - cy - ch;
    }
    const im = this.r.image(this.sheet.key, name);
    im.setPosition(left, top).setFlip(!!o.flip, !!o.vflip);
    if (cw !== f.w || ch !== f.h || cx || cy) im.setCrop(cx, cy, cw, ch);
    if (o.tint === Tint.FLASH) im.setTintFill(0xffffff);
    else if (o.tint != null) im.setTint(o.tint);
  }

  /** Text in the game's own font (screen coordinates); '.' is drawn as a dot when the font lacks it. */
  text(s, x, y, tint) {
    let cx = x;
    for (const ch of String(s).toUpperCase()) {
      const n = this.fontPrefix + ch;
      if (this.sheet.frames[n]) this.draw(n, cx, y, { tint, screen: true });
      else if (ch === '.') this.rect(cx + 3, y + 5, 2, 2, 0xffffff);
      cx += 8;
    }
  }
  fade(v) { if (v < 1) this.rect(0, 0, NES_W, NES_H, 0x000000, 1 - Math.max(0, Math.min(1, v))); }
  setClip(x, y, w, h) { this.clip = { x, y, w, h }; }
  clearClip() { this.clip = null; }
}
