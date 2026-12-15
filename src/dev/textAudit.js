// Dev-only QA tool: finds text that the 3D bowl covers at any scroll position.
// In the browser console (npm run dev):  await __auditText()
// It steps down the page, lets the bowl settle at each stop, reads the WebGL canvas
// and lists every visible line of text drawn over the bowl without a solid backing.
import { ScrollTrigger } from 'gsap/ScrollTrigger';

// .sr-only text is for screen readers and search engines only: it is never drawn.
const SKIP = '.labels, .preloader, .drawer, .sr-only, script, style, noscript, [data-audit-skip]';
const BLOCK = 'h1,h2,h3,p,li,dt,dd,a,button,strong,small,.kicker,.slide__word,.lift__word,.tape__track,.footer__brand';

function alphaOf(color) {
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (!m) return 0;
  const parts = m[1].split(/[,/]/);
  return parts[3] !== undefined ? parseFloat(parts[3]) : 1;
}

// Does something opaque (a card, tile or band) sit between this text and the canvas?
function isBacked(el) {
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    const cs = getComputedStyle(e);
    const a = alphaOf(cs.backgroundColor);
    if (a >= 0.55) return true;
    if (cs.backgroundImage !== 'none') return true;
    if (cs.backdropFilter && cs.backdropFilter !== 'none' && a >= 0.3) return true;
  }
  return false;
}

function visibleOpacity(el) {
  let o = 1;
  for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.display === 'none' || cs.visibility === 'hidden') return 0;
    o *= parseFloat(cs.opacity);
  }
  return o;
}

export async function auditText({ scene, stages, lenis, step = 0.1, threshold = 0.03 }) {
  // Time-based reveals would make results depend on timing: finish them all first.
  ScrollTrigger.getAll().forEach((st) => {
    if (!st.vars.scrub && st.animation) st.animation.progress(1);
  });

  // CSS transitions would be caught half-way at each instant stop; read end states instead.
  const freeze = document.createElement('style');
  freeze.textContent = '*,*::before,*::after{transition:none!important}';
  document.head.append(freeze);
  // The audit steps time in big jumps, which would look like a slow device: keep the
  // resolution fixed while it runs.
  const adaptive = scene.adaptive;
  scene.adaptive = false;
  const gl = scene.renderer.getContext();
  const canvas = scene.renderer.domElement;
  const hidden = [];
  scene.scene.traverse((o) => {
    if ((o.isSprite || o.isPoints) && o.visible) {
      hidden.push(o); // steam and dust are see-through; only the solid bowl counts
      o.visible = false;
    }
  });

  const nodes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeValue.trim() && !n.parentElement.closest(SKIP) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const inFixed = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true;
    return false;
  };
  while (walker.nextNode()) {
    const n = walker.currentNode;
    const fixed = inFixed(n.parentElement); // e.g. the nav turns solid once you scroll: re-check it at every stop
    if (fixed || !isBacked(n.parentElement)) nodes.push({ n, fixed, block: n.parentElement.closest(BLOCK) || n.parentElement });
  }

  const W = canvas.width;
  const H = canvas.height;
  const px = new Uint8Array(W * H * 4);
  const ratio = W / innerWidth;
  const max = document.documentElement.scrollHeight - innerHeight;
  const inc = Math.max(20, Math.round(innerHeight * step));
  const hits = new Map();
  const start = lenis.scroll;

  for (let y = 0; y <= max + inc - 1; y += inc) {
    const sy = Math.min(y, max);
    lenis.scrollTo(sy, { immediate: true, force: true });
    ScrollTrigger.update();
    for (let k = 0; k < 40; k++) scene.update(0.1, stages.frame(sy), { x: 0, y: 0 }, 0);
    // Layout check: no visible text may sit inside a stage box, bowl or no bowl.
    const stageRects = Object.entries(stages.frame(sy).stages).map(([key, st]) => [key, st.rect]);
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const alphaAt = (x, yy) => {
      const cx = Math.round(x * ratio);
      const cy = H - 1 - Math.round(yy * ratio);
      if (cx < 0 || cy < 0 || cx >= W || cy >= H) return 0;
      return px[(cy * W + cx) * 4 + 3];
    };
    // Bowl check: once it has popped in, everything drawn must stay inside its own stage box
    // (and a stage that is active must actually show the bowl).
    const active = scene.cur && stages.frame(sy).stages[scene.cur];
    if (active && scene.show === 1) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let cy = 0; cy < H; cy += 2) {
        for (let cx = 0; cx < W; cx += 2) {
          if (px[(cy * W + cx) * 4 + 3] > 160) {
            const X = cx / ratio, Y = (H - 1 - cy) / ratio;
            if (X < x0) x0 = X;
            if (X > x1) x1 = X;
            if (Y < y0) y0 = Y;
            if (Y > y1) y1 = Y;
          }
        }
      }
      const sr = active.rect;
      const tol = 6;
      // An open stage may spill up and right (toward the screen edges); the text check below
      // still catches any text that gets covered.
      const open = active.conf.open;
      const msg = x1 < 0
        ? 'bowl missing in stage ' + scene.cur
        : x0 < sr.left - tol || x1 > (open ? innerWidth : sr.right + tol) || (!open && y0 < Math.max(0, sr.top) - tol) || y1 > Math.min(innerHeight, sr.bottom) + tol
          ? 'bowl spills out of stage ' + scene.cur
          : '';
      if (msg) {
        const h = hits.get(msg) || { text: msg, at: new Set(), worst: 0 };
        h.at.add(Math.round((sy / innerHeight) * 10) / 10);
        hits.set(msg, h);
      }
    }
    for (const it of nodes) {
      if (it.fixed && isBacked(it.n.parentElement)) continue;
      const op = visibleOpacity(it.n.parentElement);
      if (op < 0.2) continue;
      const range = document.createRange();
      range.selectNodeContents(it.n);
      const lineH = parseFloat(getComputedStyle(it.n.parentElement).lineHeight) || Infinity;
      for (const r of range.getClientRects()) {
        if (r.bottom < 0 || r.top > innerHeight || r.width < 2) continue;
        let tot = 0;
        let cov = 0;
        for (let xx = r.left; xx <= r.right; xx += 3) {
          for (let yy = r.top; yy <= r.bottom; yy += 3) {
            tot++;
            if (alphaAt(xx, yy) > 160) cov++;
          }
        }
        // fixed UI (nav) floats over everything by design; the pixel test above still covers it
        // Big display type is set tighter than the font's own box, whose empty top and bottom then
        // stick out of the line: use the line itself.
        const spare = Math.max(0, (r.height - lineH) / 2);
        if (!it.fixed) for (const [key, sr] of stageRects) {
          const ix = Math.min(r.right, sr.right) - Math.max(r.left, sr.left);
          const iy = Math.min(r.bottom - spare, sr.bottom) - Math.max(r.top + spare, sr.top);
          if (ix > 2 && iy > 2) {
            const k2 = 'in stage ' + key + ': ' + it.block.textContent.replace(/\s+/g, ' ').trim().slice(0, 40);
            const h = hits.get(k2) || { text: k2, at: new Set(), worst: 0 };
            h.at.add(Math.round((sy / innerHeight) * 10) / 10);
            hits.set(k2, h);
          }
        }
        if (cov / tot > threshold) {
          const key = it.block.textContent.replace(/\s+/g, ' ').trim().slice(0, 48);
          const h = hits.get(key) || { text: key, at: new Set(), worst: 0 };
          h.at.add(Math.round((sy / innerHeight) * 10) / 10);
          h.worst = Math.max(h.worst, Math.round((cov / tot) * 100));
          hits.set(key, h);
        }
      }
    }
  }

  hidden.forEach((o) => (o.visible = true));
  scene.adaptive = adaptive;
  freeze.remove();
  lenis.scrollTo(start, { immediate: true, force: true });
  const out = [...hits.values()].map((h) => ({ text: h.text, screens: [...h.at].join(', '), worstPct: h.worst }));
  console.table(out);
  return { viewport: `${innerWidth}x${innerHeight}`, covered: out.length, out };
}
