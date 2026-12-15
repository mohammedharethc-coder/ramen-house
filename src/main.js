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
    // Keep the address bar in step so the section can be shared and Back works.
    const url = id === '#top' ? location.pathname + location.search : id;
    if (url !== location.pathname + location.search + location.hash) history.pushState(null, '', url);
  });
});
window.addEventListener('popstate', () => goTo(sectionFor(location.hash) || document.querySelector('#top')));

/* ---------- Preloader counter: shows real loading progress ---------- */
const counter = { v: 0 };
const countEl = document.querySelector('[data-count]');
const showCount = () => { countEl.textContent = Math.round(counter.v); };
let progress = 0;
const bump = (n) => {
  progress = Math.min(99, progress + n);
  gsap.to(counter, { v: progress, duration: 0.4, ease: 'power2.out', overwrite: true, onUpdate: showCount });
};
bump(15); // the page itself is here

/* ---------- 3D scene: three.js loads alongside the page instead of before it ---------- */
let scene = null;
let introStarted = false;
const playIntro = () => gsap.to(scene, { intro: 1, duration: 2.4, ease: 'power3.out' });
const sceneReady = import('./scene/RamenScene.js')
  .then(async ({ RamenScene }) => {
    bump(35);
    const s = new RamenScene(document.getElementById('webgl'));
    await s.load();
    s.setLabels(document.querySelectorAll('[data-label]'));
    bump(25);
    scene = s;
    if (introStarted) playIntro(); // arrived after the preloader gave up waiting
  })
  .catch((err) => {
    console.warn('WebGL is not available, showing the flat version.', err);
    root.classList.add('no-webgl');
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
  const b = scene.bowlScreen;
  const op = b.vis < 0.002 ? '0' : b.vis.toFixed(3);
  if (op !== glowOp) glow.style.opacity = glowOp = op;
  if (op === '0') return;
  const tf = `translate3d(${b.x.toFixed(1)}px, ${b.y.toFixed(1)}px, 0) scale(${((b.d * 1.6) / 600).toFixed(3)})`;
  if (tf !== glowTf) glow.style.transform = glowTf = tf;
});

/* ---------- Layout-dependent sizes (run before every ScrollTrigger refresh) ---------- */
const menu = document.querySelector('.menu');
const track = document.querySelector('.menu__track');
const menuDistance = () => Math.max(0, track.scrollWidth - window.innerWidth);
ScrollTrigger.addEventListener('refreshInit', () => {
  menu.style.height = `${window.innerHeight + menuDistance()}px`;
});
ScrollTrigger.addEventListener('refresh', () => stages.measure(isNarrow()));
window.addEventListener('resize', () => scene && scene.resize());

/* ---------- Hero intro ---------- */
const heroChars = splitText(document.querySelector('[data-hero-title]'));
const heroBits = '.hero__eyebrow, .hero__lead, .hero__cta, .hero__specs > div';
gsap.set(heroChars, { yPercent: 115 });
gsap.set(heroBits, { autoAlpha: 0, y: 24 });
gsap.set('.nav, .bg-kanji', { autoAlpha: 0 });

// Open the curtain as soon as the fonts and the bowl are ready (usually well under a
// second), and never hold the page longer than 3.5 s on a slow connection: the bowl then
// pops in when it arrives.
const fontsReady = document.fonts.ready.then(() => bump(25));
const timeout = new Promise((r) => setTimeout(r, 3500));
Promise.race([Promise.all([fontsReady, sceneReady]), timeout]).then(() => {
  gsap.to(counter, { v: 100, duration: 0.2, overwrite: true, onUpdate: showCount });
  const tl = gsap.timeline({ delay: 0.15, onComplete: () => document.querySelector('.preloader')?.remove() });
  tl.to('.preloader__panel--black > *', { y: -24, autoAlpha: 0, duration: 0.3, stagger: 0.04, ease: 'power2.in' })
    .to('.preloader__panel--black', { yPercent: -100, duration: 0.8, ease: 'expo.inOut' }, '-=0.1')
    .to('.preloader__panel--red', { yPercent: -100, duration: 0.8, ease: 'expo.inOut' }, '-=0.68')
    .add(() => {
      lenis.start();
      ScrollTrigger.refresh();
      if (pendingTarget) goTo(pendingTarget, false);
      pendingTarget = null;
    }, '-=0.45')
    .addLabel('intro', '-=0.75')
    .add(() => {
      introStarted = true;
      if (scene) playIntro();
    }, 'intro')
    .to(heroChars, { yPercent: 0, duration: 1.1, ease: 'expo.out', stagger: 0.025 }, 'intro+=0.1')
    .to(heroBits, { autoAlpha: 1, y: 0, duration: 0.9, ease: 'power3.out', stagger: 0.06 }, '<0.3')
    .to('.nav, .bg-kanji', { autoAlpha: 1, duration: 1.2, ease: 'power2.out' }, '<');
});

/* ---------- Scroll reveals ---------- */
document.querySelectorAll('[data-split]').forEach((el) => {
  const chars = splitText(el);
  gsap.from(chars, {
    yPercent: 115,
    duration: 1,
    ease: 'expo.out',
    stagger: 0.016,
    scrollTrigger: { trigger: el, start: 'top 88%' },
  });
});

gsap.utils.toArray('[data-reveal]').forEach((el) => {
  gsap.from(el, {
    y: 40,
    autoAlpha: 0,
    duration: 1.1,
    ease: 'power3.out',
    scrollTrigger: { trigger: el, start: 'top 90%' },
  });
});

// Hero drifts up and fades as you leave it
gsap.to('.hero__inner', {
  yPercent: -18,
  opacity: 0.15,
  ease: 'none',
  scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
});
// The big kanji sits behind the bowl and drifts away with the hero.
gsap.to('.bg-kanji span', {
  yPercent: -40,
  opacity: 0,
  ease: 'none',
  scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true },
});

/* ---------- Tapes (marquees), sped up by scroll, paused while off screen ---------- */
const tapes = gsap.utils.toArray('.tape__track').map((trackEl, i) => {
  trackEl.append(...[...trackEl.children].map((n) => n.cloneNode(true)));
  const dir = i % 2 ? -1 : 1;
  return gsap.fromTo(trackEl, { xPercent: dir > 0 ? -50 : 0 }, { xPercent: dir > 0 ? 0 : -50, duration: 26, ease: 'none', repeat: -1, paused: true });
});
ScrollTrigger.create({
  trigger: '.tapes',
  start: 'top bottom',
  end: 'bottom top',
  onToggle: (self) => tapes.forEach((t) => (self.isActive ? t.play() : t.pause())),
});
let tapeSpeed = 1;
let tapeTarget = 1;

/* ---------- Menu: horizontal scroll ---------- */
gsap.to(track, {
  x: () => -menuDistance(),
  ease: 'none',
  scrollTrigger: {
    trigger: menu,
    start: 'top top',
    end: () => `+=${menuDistance()}`,
    scrub: true,
    invalidateOnRefresh: true,
  },
});
gsap.to('.menu__progress span', {
  scaleX: 1,
  ease: 'none',
  scrollTrigger: { trigger: menu, start: 'top top', end: () => `+=${menuDistance()}`, scrub: true, invalidateOnRefresh: true },
});
const cardTilts = gsap.utils.toArray('.dish').map((card) => gsap.quickTo(card, 'rotationY', { duration: 0.8, ease: 'power3' }));
let menuOn = false;
let cardTilt = 0;
const tiltCards = (v) => {
  if (v === cardTilt) return;
  cardTilt = v;
  cardTilts.forEach((fn) => fn(v));
};
ScrollTrigger.create({ trigger: menu, start: 'top bottom', end: 'bottom top', onToggle: (self) => { menuOn = self.isActive; } });
// The menu photos are lazy so they don't slow the first load. The cards slide in sideways
// from a clipped track, so fetch all of them once the menu is near, not card by card.
const menuImgs = menu.querySelectorAll('img[loading="lazy"]');
new IntersectionObserver((entries, io) => {
  if (!entries.some((e) => e.isIntersecting)) return;
  menuImgs.forEach((img) => { img.loading = 'eager'; });
  io.disconnect();
}, { rootMargin: '150% 0px' }).observe(menu);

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
  autoAlpha: 0,
  duration: 1,
  ease: 'power3.out',
  scrollTrigger: { trigger: '.lift', start: 'top -60%', toggleActions: 'play none none reverse' },
});

/* ---------- Bento tiles flip up in 3D ---------- */
gsap.from('.tile', {
  rotationX: -60,
  y: 80,
  autoAlpha: 0,
  duration: 1.2,
  ease: 'expo.out',
  stagger: 0.07,
  clearProps: 'transform',
  scrollTrigger: { trigger: '.bento', start: 'top 82%' },
});
document.querySelectorAll('[data-countup]').forEach((el) => {
  const end = parseFloat(el.dataset.countup);
  const decimals = parseInt(el.dataset.decimals || '0', 10);
  const obj = { v: 0 };
  gsap.to(obj, {
    v: end,
    duration: 1.6,
    ease: 'power2.out',
    onUpdate: () => { el.textContent = obj.v.toFixed(decimals); },
    scrollTrigger: { trigger: el, start: 'top 85%' },
  });
});

/* ---------- Nav and progress bar ---------- */
const nav = document.querySelector('.nav');
const bar = document.querySelector('.progress span');
let lastScroll = 0;
lenis.on('scroll', ({ scroll, velocity, progress }) => {
  nav.classList.toggle('is-solid', scroll > 40);
  nav.classList.toggle('is-hidden', scroll > lastScroll + 2 && scroll > window.innerHeight * 0.6);
  if (scroll < lastScroll - 2) nav.classList.remove('is-hidden');
  lastScroll = scroll;
  bar.style.transform = `scaleX(${progress || 0})`;

  tapeTarget = 1 + Math.min(Math.abs(velocity) / 6, 5);
  if (menuOn) tiltCards(Math.round(gsap.utils.clamp(-22, 22, -velocity * 0.7) * 4) / 4);
});
gsap.ticker.add((time, deltaMs) => {
  // Marquee speed follows the scroll speed; card tilt settles when scrolling stops.
  const still = Math.abs(lenis.velocity) < 0.05;
  if (still) tapeTarget = 1;
  const next = tapeSpeed + (tapeTarget - tapeSpeed) * Math.min(1, deltaMs / 140);
  if (Math.abs(next - tapeSpeed) > 0.002) {
    tapeSpeed = next;
    tapes.forEach((t) => t.timeScale(tapeSpeed));
  }
  if (still) tiltCards(0);
});

/* ---------- Google Map: loads only when the Visit section is close ---------- */
const mapFrame = document.querySelector('iframe[data-src]');
if (mapFrame) {
  new IntersectionObserver((entries, io) => {
    if (!entries[0].isIntersecting) return;
    mapFrame.src = mapFrame.dataset.src;
    io.disconnect();
  }, { rootMargin: '100% 0px' }).observe(mapFrame);
}

/* ---------- Cursor + magnetic buttons (mouse only) ---------- */
if (finePointer && !reduceMotion) {
  const dot = document.querySelector('.cursor');
  const ring = document.querySelector('.cursor-ring');
  const dx = gsap.quickTo(dot, 'x', { duration: 0.12, ease: 'power3' });
  const dy = gsap.quickTo(dot, 'y', { duration: 0.12, ease: 'power3' });
  const rx = gsap.quickTo(ring, 'x', { duration: 0.5, ease: 'power3' });
  const ry = gsap.quickTo(ring, 'y', { duration: 0.5, ease: 'power3' });
  window.addEventListener('pointermove', (e) => {
    root.classList.add('has-cursor');
    dx(e.clientX); dy(e.clientY); rx(e.clientX); ry(e.clientY);
  }, { passive: true });
  document.addEventListener('pointerover', (e) => {
    ring.classList.toggle('is-hover', !!e.target.closest('a, button, .dish'));
  });
  document.documentElement.addEventListener('pointerleave', () => root.classList.remove('has-cursor'));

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
