import './style.css';
import Lenis from 'lenis';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { StageDirector } from './stages.js';
import { splitText } from './split.js';

gsap.registerPlugin(ScrollTrigger);

const root = document.documentElement;

// Clickjacking guard. GitHub Pages can't send the header that forbids framing, so if another
// site loads this page inside a frame, cover it with one link that opens the real address.
if (window.top !== window.self) {
  const cover = document.createElement('a');
  cover.className = 'framed';
  cover.href = location.origin + location.pathname;
  cover.target = '_top';
  cover.textContent = 'Open the Ramen House website ↗';
  document.body.append(cover);
}

const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// "Pause animation" (nav bar): stops everything that moves by itself. On from the
// start when the device asks for less motion. Not remembered: the site stores nothing.
let still = reduceMotion;
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
const isNarrow = () => window.innerWidth < 900 || window.innerWidth / window.innerHeight < 0.85;

// Every section has its own address (/#broth, /#menu, /#visit ...). A link like that opens
// the page and, once it has loaded, scrolls to that section.
// The address is untrusted (anyone can write a link), so it is only ever looked up as the
// name of one of the page's sections, never run as a selector.
const sectionFor = (hash) => {
  const id = (hash || '').slice(1);
  const el = /^[a-z]+$/.test(id) ? document.getElementById(id) : null;
  return el && el.matches('main > section') ? el : null;
};
let pendingTarget = sectionFor(location.hash);
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
window.scrollTo(0, 0);

/* ---------- Smooth scroll ---------- */
const lenis = new Lenis({ lerp: reduceMotion ? 1 : 0.12, smoothWheel: !reduceMotion });
lenis.on('scroll', ScrollTrigger.update);
gsap.ticker.add((time) => lenis.raf(time * 1000));
gsap.ticker.lagSmoothing(0);
lenis.stop();

const goTo = (target, smooth = true) => lenis.scrollTo(target, smooth ? { duration: 1.1 } : { immediate: true, force: true });
document.querySelectorAll('a[href^="#"]').forEach((a) => {
  a.addEventListener('click', (e) => {
    const id = a.getAttribute('href');
    const target = sectionFor(id);
    if (!target) return;
    e.preventDefault();
    goTo(target);
    // Keyboard and screen-reader users carry on from the section they jumped to.
    target.tabIndex = -1;
    target.focus({ preventScroll: true });
    // Keep the address bar in step so the section can be shared and Back works.
    const url = id === '#top' ? location.pathname + location.search : id;
    if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url);
  });
});
window.addEventListener('popstate', () => goTo(sectionFor(location.hash) || document.querySelector('#top')));

/* ---------- 3D scene: three.js loads alongside the page instead of before it ---------- */
let scene = null;
let introStarted = false;
const playIntro = () => gsap.to(scene, { intro: 1, duration: 2.4, ease: 'power3.out' });
const sceneReady = import('./scene/RamenScene.js')
  .then(async ({ RamenScene }) => {
    const s = new RamenScene(document.getElementById('webgl'));
    await s.load();
    s.setLabels(document.querySelectorAll('[data-label]'));
    s.still = still;
    scene = s;
    if (introStarted) playIntro(); // arrived after the preloader gave up waiting
  })
  .catch((err) => {
    console.warn('WebGL is not available, showing the flat version.', err);
    root.classList.add('no-webgl');
    // No 3D on this device: show the ramen photo in the hero instead of an empty circle.
    const photo = new Image(720, 540);
    photo.src = document.querySelector('[data-dish="ramen"] img').src.replace('-400', '-720');
    photo.alt = '';
    photo.className = 'stage__photo';
    document.querySelector('.hero__stage').append(photo);
  });

const stages = new StageDirector(document.querySelectorAll('[data-stage]'));
stages.measure(isNarrow());
if (import.meta.env.DEV) {
  window.__ramen = { get scene() { return scene; }, stages, lenis };
  // QA helper: run `await __auditText()` in the console to list text the bowl covers.
  window.__auditText = (opts) => import('./dev/textAudit.js').then((m) => m.auditText({ scene, stages, lenis, ...opts }));
}
const pointer = { x: 0, y: 0 };
const glow = document.querySelector('.glow');
const GLOWS = new Set(['lift', 'visit']); // the red glow only suits the black sections

window.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = (e.clientY / window.innerHeight) * 2 - 1;
}, { passive: true });

let glowTf = '';
let glowOp = '';
gsap.ticker.add((time, deltaMs) => {
  if (!scene) return;
  const dt = Math.min(deltaMs / 1000, 1 / 20);
  scene.update(dt, stages.frame(lenis.scroll), pointer, lenis.velocity);
  // Only touch the glow's style when it actually changes (it sits still most of the time).
  // It never goes fully to 0: the browser would set it up again on first sight, a 0.3 s stutter.
  const b = scene.bowlScreen;
  const op = b.vis < 0.002 || !GLOWS.has(scene.cur) ? '0.004' : b.vis.toFixed(3);
  if (op !== glowOp) glow.style.opacity = glowOp = op;
  if (op === '0.004') return;
  const tf = `translate3d(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px, 0) scale(${((b.d * 1.6) / 600).toFixed(3)})`;
  if (tf !== glowTf) glow.style.transform = glowTf = tf;
});

/* ---------- Layout-dependent sizes (after every ScrollTrigger refresh) ---------- */
ScrollTrigger.addEventListener('refresh', () => {
  stages.measure(isNarrow());
  measureFlood();
  measureMenu();
});
window.addEventListener('resize', () => scene && scene.resize());

/* ---------- Hero: the logo's red circle sits behind the bowl, then floods the screen ---------- */
const hero = document.querySelector('.hero');
const floodEl = document.querySelector('.hero__flood');
const heroStage = document.querySelector('.hero__stage');
const LOADER_R = 56; // radius of the preloader's circle: the hero circle grows out of it
const flood = { x: 0, y: 0, sx: 0, sy: 0, r0: LOADER_R, r1: 1, intro: 0, p: 0 };
const floodEase = gsap.parseEase('power2.in');
const mix = (a, b, t) => a + (b - a) * t;
const stacked = () => window.innerWidth <= 900;
function drawFlood() {
  if (stacked()) {
    // Phones: the circle grows upward from a fixed lower edge, so it never runs behind the
    // small text below it.
    const r = mix(mix(LOADER_R, flood.r0, flood.intro), flood.r1, floodEase(flood.p));
    const y = mix(flood.sy, flood.y + flood.r0 - r, flood.intro);
    floodEl.style.clipPath = `circle(${r.toFixed(1)}px at ${flood.x.toFixed(1)}px ${y.toFixed(1)}px)`;
    return;
  }
  if (flood.p >= 1) {
    floodEl.style.clipPath = 'none';
    return;
  }
  const r = mix(mix(LOADER_R, flood.r0, flood.intro), flood.r1, floodEase(flood.p));
  const x = mix(flood.sx, flood.x, flood.intro);
  const y = mix(flood.sy, flood.y, flood.intro);
  floodEl.style.clipPath = `circle(${r.toFixed(1)}px at ${x.toFixed(1)}px ${y.toFixed(1)}px)`;
}
function measureFlood() {
  const box = floodEl.getBoundingClientRect();
  const st = heroStage.getBoundingClientRect();
  flood.x = st.left + st.width / 2 - box.left;
  flood.y = st.top + st.height / 2 - box.top;
  flood.sx = window.innerWidth / 2;
  flood.sy = window.innerHeight / 2;
  flood.r0 = Math.min(st.width * 0.48, st.height * (stacked() ? 0.49 : 0.55));
  flood.r1 = stacked() ? box.width * 1.25 : Math.hypot(Math.max(flood.x, box.width - flood.x), Math.max(flood.y, box.height - flood.y)) + 2;
  drawFlood();
}
const setFlood = (self) => {
  flood.p = self.progress;
  drawFlood();
};
ScrollTrigger.create({
  trigger: hero,
  start: 'top top',
  // Wide screens hold the hero still while it floods; phones flood it as it scrolls away.
  end: () => `+=${Math.round(window.innerWidth <= 900 ? hero.offsetHeight * 0.62 : hero.offsetHeight - window.innerHeight)}`,
  onUpdate: setFlood,
  onRefresh: setFlood,
});
gsap.matchMedia().add('(min-width: 901px)', () => {
  gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom bottom', scrub: true } })
    .to('.hero__title .line:nth-of-type(2)', { xPercent: -14, opacity: 0, duration: 0.5 }, 0.04)
    .to('.hero__title .line:nth-of-type(3)', { xPercent: 14, opacity: 0, duration: 0.5 }, 0.04)
    .to('.hero__copy, .hero__facts', { y: 40, opacity: 0, duration: 0.3 }, 0.04)
    .to({}, { duration: 0.46 });
});

const heroChars = splitText(document.querySelector('[data-hero-title]'));
const heroBits = '.hero__lead, .hero__copy .btn, .hero__facts > div';
gsap.set(heroChars, { yPercent: 115 });
gsap.set(heroBits, { autoAlpha: 0, y: 24 });
gsap.set('.nav', { autoAlpha: 0 });

// Open the curtain as soon as the fonts and the bowl are ready (usually well under a
// second), and never hold the page longer than 3.5 s on a slow connection: the bowl then
// pops in when it arrives.
const fontsReady = document.fonts.ready;
const timeout = new Promise((r) => setTimeout(r, 3500));
Promise.race([Promise.all([fontsReady, sceneReady]), timeout]).then(() => {
  gsap.timeline({ delay: 0.15 })
    .to('.preloader__disc', { color: 'rgba(250, 250, 250, 0)', duration: 0.25 })
    .add(() => {
      lenis.start();
      ScrollTrigger.refresh();
      if (pendingTarget) goTo(pendingTarget, false);
      pendingTarget = null;
      document.querySelector('.preloader').remove(); // the hero's own circle is in the same place
      introStarted = true;
      if (scene) playIntro();
    })
    .addLabel('intro')
    .to(flood, { intro: 1, duration: 1.3, ease: 'expo.inOut', onUpdate: drawFlood }, 'intro')
    .to(heroChars, { yPercent: 0, duration: 1.1, ease: 'expo.out', stagger: 0.022 }, 'intro+=0.35')
    .to(heroBits, { autoAlpha: 1, y: 0, duration: 0.9, ease: 'power3.out', stagger: 0.06 }, 'intro+=0.7')
    .to('.nav', { autoAlpha: 1, duration: 0.8, ease: 'power2.out' }, 'intro+=0.6');
});

/* ---------- Scroll reveals ---------- */
document.querySelectorAll('[data-split]').forEach((el) => {
  const chars = splitText(el);
  if (reduceMotion) return;
  gsap.from(chars, {
    yPercent: 115,
    duration: 1,
    ease: 'expo.out',
    stagger: 0.016,
    scrollTrigger: { trigger: el, start: 'top 88%' },
  });
});

if (!reduceMotion) gsap.utils.toArray('[data-reveal]').forEach((el) => {
  gsap.from(el, {
    y: 40,
    opacity: 0,
    duration: 1.1,
    ease: 'power3.out',
    scrollTrigger: { trigger: el, start: 'top 90%' },
  });
});

// Section edges rise as an arc (the rim of the bowl) and flatten as they fill the screen.
gsap.utils.toArray('[data-arc]').forEach((el) => {
  gsap.fromTo(el, { '--arc': '14vh' }, {
    '--arc': '0vh',
    ease: 'none',
    scrollTrigger: { trigger: el, start: 'top bottom', end: 'top 12%', scrub: true },
  });
});

/* ---------- Tapes (marquees), sped up by scroll, paused while off screen ---------- */
const tapes = gsap.utils.toArray('.tape__track').map((trackEl, i) => {
  trackEl.append(...[...trackEl.children].map((n) => n.cloneNode(true)));
  const dir = i % 2 ? -1 : 1;
  return gsap.fromTo(trackEl, { xPercent: dir > 0 ? -50 : 0 }, { xPercent: dir > 0 ? 0 : -50, duration: 26, ease: 'none', repeat: -1, paused: true });
});
let tapesInView = false;
const runTapes = () => tapes.forEach((t) => (tapesInView && !still ? t.play() : t.pause()));
ScrollTrigger.create({
  trigger: '.tapes',
  start: 'top bottom',
  end: 'bottom top',
  onToggle: (self) => {
    tapesInView = self.isActive;
    runTapes();
  },
});
let tapeSpeed = 1;
let tapeTarget = 1;

/* ---------- Menu: scrolling floods the screen with the next dish ---------- */
const menu = document.querySelector('.menu');
const pin = document.querySelector('.menu__pin');
const slides = [...document.querySelectorAll('.slide')];
const tabs = [...document.querySelectorAll('[data-tab]')];
const tabMark = document.querySelector('.tabs__mark');
const hole = { x: 0, y: 0, r: 1 }; // the circle the next dish opens through: centred on the plate
let dish = 0;
let dishAnim = null;

const openSlide = (el, r) => { el.style.clipPath = `circle(${r.toFixed(1)}px at ${hole.x.toFixed(1)}px ${hole.y.toFixed(1)}px)`; };
const markTab = () => {
  const t = tabs[dish];
  tabMark.style.width = `${t.offsetWidth}px`;
  tabMark.style.transform = `translateX(${t.offsetLeft}px)`;
};
function measureMenu() {
  const box = pin.getBoundingClientRect();
  const pl = slides[0].querySelector('.slide__plate').getBoundingClientRect();
  hole.x = pl.left + pl.width / 2 - box.left;
  hole.y = pl.top + pl.height / 2 - box.top;
  hole.r = Math.hypot(Math.max(hole.x, box.width - hole.x), Math.max(hole.y, box.height - hole.y)) + 2;
  // Make each dish's word as wide as the screen allows, without outgrowing its row.
  slides.forEach((el) => {
    const row = el.querySelector('.slide__word');
    const word = row.firstElementChild;
    row.style.setProperty('--fit', '100px');
    const size = Math.min((row.clientWidth / word.offsetWidth) * 100, (row.clientHeight * 0.94) / 0.76);
    row.style.setProperty('--fit', `${size.toFixed(1)}px`);
  });
  markTab();
}
function showDish(i) {
  if (i === dish) return;
  if (dishAnim) dishAnim.progress(1); // still opening the last one: finish it now
  const dir = i > dish ? 1 : -1;
  const from = slides[dish];
  const to = slides[i];
  dish = i;
  tabs.forEach((t, n) => (n === i ? t.setAttribute('aria-current', 'true') : t.removeAttribute('aria-current')));
  markTab();
  from.classList.remove('is-on');
  to.classList.add('is-on');
  slides.forEach((el) => { el.style.zIndex = el === to ? 3 : el === from ? 2 : 1; });
  const finish = () => {
    to.style.clipPath = 'none';
    slides.forEach((el) => { if (el !== to) openSlide(el, 0); });
    gsap.set(from.querySelector('.slide__word span'), { x: 0 });
    dishAnim = null;
  };
  if (reduceMotion) {
    finish();
    return;
  }
  const c = { r: 0 };
  const w = window.innerWidth;
  openSlide(to, 0);
  dishAnim = gsap.timeline({ onComplete: finish })
    .to(c, { r: hole.r, duration: 1.05, ease: 'power3.inOut', onUpdate: () => openSlide(to, c.r) }, 0)
    .to(from.querySelector('.slide__word span'), { x: -dir * w * 0.14, duration: 1, ease: 'power2.in' }, 0)
    .fromTo(to.querySelector('.slide__word span'), { x: dir * w * 0.3 }, { x: 0, duration: 1.1, ease: 'power3.out' }, 0.35)
    .fromTo(to.querySelector('.plate'), { rotation: dir * 40 }, { rotation: 0, duration: 1.4, ease: 'power3.out' }, 0.1)
    .fromTo(to.querySelectorAll('.garnish'), { x: dir * w * 0.22, scale: 0.4 }, { x: 0, scale: 1, duration: 1.1, ease: 'back.out(1.3)', stagger: 0.07 }, 0.4)
    .fromTo(to.querySelectorAll('.slide__copy > *, .slide__meta > div'), { y: 34, opacity: 0 }, { y: 0, opacity: 1, duration: 0.7, ease: 'power3.out', stagger: 0.05 }, 0.55);
}
slides[0].classList.add('is-on');

const menuST = ScrollTrigger.create({
  trigger: menu,
  start: 'top top',
  end: 'bottom bottom',
  onUpdate: (self) => showDish(Math.min(slides.length - 1, Math.floor(self.progress * slides.length))),
});
// Tabs, arrows, keys and swipes jump to that dish's place in the scroll. The menu is pinned
// there, so the jump itself can't be seen: only the flood.
const goToDish = (i) => {
  if (i < 0 || i >= slides.length) return;
  lenis.scrollTo(menuST.start + ((i + 0.5) / slides.length) * (menuST.end - menuST.start), { immediate: true, force: true });
};
tabs.forEach((t, i) => t.addEventListener('click', () => goToDish(i)));
document.querySelectorAll('[data-step]').forEach((b) => {
  b.addEventListener('click', () => goToDish((dish + Number(b.dataset.step) + slides.length) % slides.length));
});
window.addEventListener('keydown', (e) => {
  const menuOn = lenis.scroll > menuST.start - 4 && lenis.scroll < menuST.end + 4;
  if (!menuOn || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'ArrowRight') goToDish(dish + 1);
  if (e.key === 'ArrowLeft') goToDish(dish - 1);
});
let swipe = null;
pin.addEventListener('pointerdown', (e) => { swipe = { x: e.clientX, y: e.clientY }; });
window.addEventListener('pointerup', (e) => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x;
  const dy = e.clientY - swipe.y;
  swipe = null;
  if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) goToDish(dish + (dx < 0 ? 1 : -1));
});
window.addEventListener('pointercancel', () => { swipe = null; });
// Tabbing to a link inside a dish that isn't showing brings that dish up.
slides.forEach((el, i) => el.addEventListener('focusin', () => { if (i !== dish) goToDish(i); }));

// The menu photos are lazy so they don't slow the first load. They sit stacked and clipped,
// so fetch all of them before the menu is near: one after the other, as a whole batch arriving
// at once makes the scroll stutter.
const menuImgs = menu.querySelectorAll('img[loading="lazy"]');
new IntersectionObserver(async (entries, io) => {
  if (!entries.some((e) => e.isIntersecting)) return;
  io.disconnect();
  for (const img of menuImgs) {
    img.loading = 'eager';
    await img.decode().catch(() => {}); // a photo that fails to load must not stop the rest
  }
}, { rootMargin: '250% 0px' }).observe(menu);

/* ---------- Lift: words light up as the noodles rise ---------- */
const liftWords = gsap.utils.toArray('.lift__word');
ScrollTrigger.create({
  trigger: '.lift',
  start: 'top top',
  end: 'bottom bottom',
  onUpdate: (self) => liftWords.forEach((w, i) => w.classList.toggle('is-on', self.progress > 0.1 + i * 0.26)),
  onLeaveBack: () => liftWords.forEach((w) => w.classList.remove('is-on')),
});
gsap.from('.lift__note', {
  y: 30,
  opacity: 0,
  duration: 1,
  ease: 'power3.out',
  scrollTrigger: { trigger: '.lift', start: 'top -60%', toggleActions: 'play none none reverse' },
});

/* ---------- Numbers ---------- */
gsap.from('.fact strong', {
  yPercent: 60,
  opacity: 0,
  duration: 1,
  ease: 'expo.out',
  stagger: 0.09,
  scrollTrigger: { trigger: '.facts__list', start: 'top 82%' },
});

/* ---------- Nav and progress bar ---------- */
const nav = document.querySelector('.nav');
const bar = document.querySelector('.nav__bar span');
let lastScroll = 0;
lenis.on('scroll', ({ scroll, velocity, progress }) => {
  // Hidden on the way down, back on the way up; a scroll that is settling changes nothing.
  if (scroll < lastScroll - 2 || scroll < window.innerHeight * 0.6) nav.classList.remove('is-hidden');
  else if (scroll > lastScroll + 2) nav.classList.add('is-hidden');
  lastScroll = scroll;
  bar.style.transform = `scaleX(${progress || 0})`;

  tapeTarget = 1 + Math.min(Math.abs(velocity) / 6, 5);
});
gsap.ticker.add((time, deltaMs) => {
  // Marquee speed follows the scroll speed.
  const still = Math.abs(lenis.velocity) < 0.05;
  if (still) tapeTarget = 1;
  const next = tapeSpeed + (tapeTarget - tapeSpeed) * Math.min(1, deltaMs / 140);
  if (Math.abs(next - tapeSpeed) > 0.002) {
    tapeSpeed = next;
    tapes.forEach((t) => t.timeScale(tapeSpeed));
  }
});

/* ---------- Google map: nothing is loaded from Google until the visitor asks ---------- */
const map = document.querySelector('.map');
map.querySelector('[data-show-map]').addEventListener('click', () => {
  const frame = document.createElement('iframe');
  frame.title = 'Google map showing Ramen House in Mumbra';
  // Google's map may draw itself and open its own links, but can't move this page.
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  frame.src = map.dataset.map;
  map.replaceChildren(frame); // Google's map has its own "Open in Maps" link
  map.classList.add('is-open');
  frame.focus({ preventScroll: true });
});

/* ---------- Keyboard: never leave the focus on something that can't be seen ---------- */
// The hero's links fade out while it is pinned; tabbing back to them brings the hero back.
hero.addEventListener('focusin', (e) => {
  if (!stacked() && lenis.scroll > 4 && e.target.matches('a:focus-visible')) lenis.scrollTo(0, { immediate: true, force: true });
});

/* ---------- Pause animation ---------- */
const motionBtns = document.querySelectorAll('[data-motion]');
function setStill(on) {
  still = on;
  if (scene) scene.still = on;
  root.classList.toggle('is-still', on);
  runTapes();
  const label = on ? 'Play animation' : 'Pause animation';
  motionBtns.forEach((b) => {
    if (b.firstElementChild) {
      b.setAttribute('aria-label', label);
      b.title = label;
    } else b.textContent = label;
  });
}
motionBtns.forEach((b) => b.addEventListener('click', () => setStill(!still)));
setStill(still);

/* ---------- Magnetic buttons (mouse only) ---------- */
if (finePointer && !reduceMotion) {
  document.querySelectorAll('[data-magnetic]').forEach((btn) => {
    const mx = gsap.quickTo(btn, 'x', { duration: 0.6, ease: 'power3' });
    const my = gsap.quickTo(btn, 'y', { duration: 0.6, ease: 'power3' });
    btn.addEventListener('pointermove', (e) => {
      const r = btn.getBoundingClientRect();
      mx((e.clientX - r.left - r.width / 2) * 0.3);
      my((e.clientY - r.top - r.height / 2) * 0.35);
    });
    btn.addEventListener('pointerleave', () => { mx(0); my(0); });
  });
}

// Re-measure once fonts change text sizes.
document.fonts.ready.then(() => ScrollTrigger.refresh());
