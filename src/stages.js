// Where the bowl appears. Each section reserves an empty box in its layout (an element
// with data-stage). The bowl fits itself inside the box that is in view, stays put while
// the box allows it (like CSS sticky), and hops to the next box instead of sliding across
// text. Text never sits inside a stage, so the bowl can never cover it.

const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// rx: tilt toward the camera. maxH: largest share of the screen height the bowl may use.
// fit: extra parts the box must hold ('explode' = toppings floating apart, 'lift' = raised
// chopsticks). padX: room (px) kept free at each side for the topping labels. open: the
// raised parts may leave the box upward (by this share of the screen height, past the top of
// the screen) and to the right, up to the screen edge; only for boxes with no text around them.
// expo: exposure; lower on the white section so pale toppings stand out. dust: floating red dust
// (black sections only). drive(p): values driven by scroll progress p (0..1) through a pinned section.
export const STAGES = {
  // the bowl tips toward you while the red floods the screen
  hero: { rx: 0.42, maxH: 1, dust: 1, drive: (p) => ({ rx: 0.42 + 0.7 * smooth(0.1, 0.9, p) }) },
  broth: { rx: 1.0, maxH: 0.82 },
  anatomy: {
    rx: 0.3,
    maxH: 1,
    fit: 'explode',
    padX: 140,
    steam: 0,
    expo: 0.74,
    drive: (p) => ({ explode: smooth(0.02, 0.42, p) * (1 - smooth(0.88, 1, p)) }),
    m: { rx: 0.2, padX: 0 },
  },
  lift: {
    rx: 0.3,
    maxH: 1,
    fit: 'lift',
    align: 'bottom',
    open: 0.1,
    dust: 1,
    drive: (p) => ({ lift: smooth(0.06, 0.72, p) }),
    m: { open: 0 }, // phones: the text sits above the bowl, so everything stays in the box
  },
  visit: { rx: 0.5, maxH: 0.7, dust: 1 },
  footer: { rx: 0.55, maxH: 0.6 },
};

const DEFAULTS = { rx: 0.5, ry: 0, steam: 1, maxH: 0.7, padX: 0, fit: null, align: 'center', open: 0, expo: 1, dust: 0, drive: null };

export class StageDirector {
  constructor(elements) {
    this.items = [...elements].map((el) => ({ el, key: el.dataset.stage }));
    this.active = null;
    this.out = { key: null, stages: {} };
  }

  measure(narrow) {
    for (const it of this.items) {
      const { m, ...rest } = STAGES[it.key];
      it.conf = { ...DEFAULTS, ...rest, ...(narrow && m ? m : {}) };
      const sec = it.el.closest('section, footer') || it.el;
      it.secTop = sec.getBoundingClientRect().top + window.scrollY;
      it.secH = sec.offsetHeight;
    }
  }

  frame(scroll) {
    const vh = window.innerHeight;
    const stages = this.out.stages;
    let best = null;
    for (const it of this.items) {
      if (!it.conf) continue;
      const r = it.el.getBoundingClientRect();
      if (r.width < 40 || r.height < 40) {
        it.score = 0; // this stage is switched off at the current screen size
        delete stages[it.key];
        continue;
      }
      // How much of the bowl's box would be on screen if it stuck to the middle of the view.
      // When the box also holds parts above the bowl (floating toppings, raised chopsticks),
      // the bowl itself sits in the lower part, so only that part counts.
      let need = Math.min(r.height, vh * it.conf.maxH);
      let top = r.top;
      if (it.conf.fit || it.conf.align === 'bottom') {
        need /= 2;
        top = Math.max(r.top, r.bottom - need);
      }
      const vis = Math.max(0, Math.min(r.bottom, vh) - Math.max(top, 0));
      it.score = Math.min(1, vis / need);
      const p = Math.min(1, Math.max(0, (scroll - it.secTop) / Math.max(1, it.secH - vh)));
      const params = { rx: it.conf.rx, ry: it.conf.ry, steam: it.conf.steam, explode: 0, lift: 0, expo: it.conf.expo };
      if (it.conf.drive) Object.assign(params, it.conf.drive(p));
      stages[it.key] = { rect: r, conf: it.conf, params };
      if (!best || it.score > best.score) best = it;
    }

    // Stay in the current stage until another one clearly has more room.
    const cur = this.items.find((it) => it.key === this.active);
    if (cur && cur.score >= 0.5 && !(best && best !== cur && best.score > cur.score + 0.12)) {
      // keep it
    } else {
      this.active = best && best.score >= 0.4 ? best.key : null;
    }
    this.out.key = this.active;
    return this.out;
  }
}
