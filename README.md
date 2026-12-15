# Ramen House: Where Noodles Meet Soul

A scroll-animated 3D website for Ramen House (Shop No. 27, MM Valley Complex, Central Heights, Mumbra, Thane).

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm run build    # static site in dist/, ready for Netlify, Vercel or any host
npm run preview  # serve the built site at http://localhost:4173 (test speed here, not in dev)
npm run fonts    # re-trim the self-hosted fonts after adding new Japanese words or symbols
```

## Web address, sitemap and link previews

The site is live at https://mohammedharethc-coder.github.io/ramen-house/. Every push to `main` rebuilds and publishes it (`.github/workflows/deploy.yml`), and that build fills in the address by itself.

To build for another host, set the site's address first, in a `.env` file next to `package.json`:

```
SITE_URL=https://your-domain.in
```

The build then writes `sitemap.xml`, `robots.txt` (pointing to the sitemap), the canonical link, `og:url` and the share image's full address. On Vercel and Netlify the address is filled in automatically if `SITE_URL` is missing. Without any address the build still works but leaves those out and prints a warning. This is set up in `vite.config.js`, which also adds Google's "Restaurant" structured data (name, address, map position, phone, cuisine, Instagram, Maps listing) and lists every menu photo in the sitemap for Google Images. `404.html` is the page shown for addresses that don't exist.

Every section has its own link: `/#broth`, `/#bowl`, `/#menu`, `/#slurp`, `/#numbers`, `/#visit`. Opening one scrolls to that section once the page has loaded, the menu links update the address bar, and Back works. The map and "Get directions" open the restaurant's own Google Maps listing (`maps.google.com/?cid=12399945402458445863`, "Ramen House Thane").

## Privacy and terms

- `privacy.html` and `terms.html` are linked in the footer. They describe what the site does today: no cookies, no analytics, no forms, nothing saved on the visitor's device. **If you add any of those, change the privacy page and its date first.**
- The Google map loads only after "Show the map" is pressed (`.map` in `index.html`, `src/main.js`). Until then the site contacts nobody but its own host.
- The privacy page promises that calls, messages and order details are deleted after **90 days**, and that privacy requests get an answer within 30 days. The restaurant has to keep those promises; change the numbers if they don't fit.
- Neither page is legal advice. The owner should read both, and ideally a lawyer too.

## Accessibility

- Everything works from the keyboard: two skip links come first, focus always shows as a double ring (white and black, so it is visible on every colour), arrow keys change the dish.
- "Pause animation" (nav bar, computers only) stops everything that moves by itself. It starts paused when the device asks for reduced motion.
- Text contrast is at least 4.5:1, or 3:1 for large type. Small text on the bright red must be black.
- Fading things in: animate `opacity`, never `autoAlpha`/`visibility`. Hidden links can't be reached with Tab.

## Security

- **Content-Security-Policy** (`security()` in `vite.config.js`, builds only): the browser runs and loads only the site's own files plus the Google map. Adding a new outside service (analytics, a chat or booking widget, another embed) needs its address added there, or the browser will block it. Writing HTML from script (`innerHTML`) is refused too; build elements instead.
- **Framing**: GitHub Pages can't send the header that forbids other sites from framing the page, so `src/main.js` covers the page with a link to the real site when it is framed.
- **Section links**: the part after `#` in the address is only accepted as the name of a section.
- **Deploys**: the GitHub Actions are pinned to exact commits, each job has only the access it needs, and npm packages can't run install scripts. Run `npm audit` now and then.

## Speed

- three.js (the 3D bowl) is a separate file that downloads alongside the page and is built in small steps behind the preloader, so the page never freezes for long while loading. The preloader opens as soon as fonts and the bowl are ready (at most 3.5 s; on a very slow connection the bowl pops in when it arrives).
- The 3D canvas draws at most ~3.7 million pixels a frame and lowers its resolution by itself on devices that can't hold 45 fps. Nothing of the bowl is drawn while it is off screen (menu, numbers).
- Fonts are self-hosted and trimmed to the characters the site uses (65 kB for all three files). Run `npm run fonts` after adding new Japanese text or symbols, or they will show in a fallback font.
- Menu photos are WebP in two sizes and load one after the other shortly before the menu; the Google map only loads when asked for.

## Design

The whole page grows out of the logo's red circle. Each section is one flat brand colour, and the next colour arrives as a circle or a rising curve.

- **Hero**: the red circle sits behind the bowl and floods the screen as you scroll (`drawFlood()` in `src/main.js`).
- **Colours**: `data-tone="black|red|deep|white"` on a section sets its background, text and button colours (top of `src/style.css`). Small text on bright red is black, because white is hard to read there; white on red is for big type only.
- **Menu**: one full-screen slide per dish (`.slide` in `index.html`). The tabs, arrows, arrow keys and swiping all call `showDish()`, which opens the new dish as a circle from the plate. To add a dish, copy a `.slide`, give it its own `data-dish`, and add a `data-tab` button. The giant word sizes itself to the screen.
- **Type sizes** are the `--t-*` values at the top of `src/style.css`. Text to read is never under 16 px; only the logo, the topping labels and their numbers are smaller.
- **Toppings around the plates** (`public/img/garnish/`) are pictures of the site's own 3D toppings, not stock photos.
- **Phones** (900 px and narrower) get a single column, no section links in the nav bar, and no pinned hero.
- **No 3D on the device**: the hero shows the ramen photo as a round plate instead. **Reduced motion** (a device setting) turns off smooth scrolling, the dish transitions, the fade-ins and everything that moves by itself, the bowl included.

## How it's built

- **Three.js**: the ramen bowl is a procedural 3D model (`src/scene/RamenScene.js`). Textures are drawn in code (`src/scene/textures.js`), so there are no model files to load.
- **GSAP ScrollTrigger + Lenis**: smooth scrolling and the scroll animations (`src/main.js`).
- **Bowl stages**: each section that shows the bowl has an empty `data-stage` box in `index.html`, sized in `src/style.css`. The bowl fits itself inside the box that is in view and hops to the next box instead of sliding across text, so text never sits under it. `src/stages.js` sets the tilt, size limit and scroll effects for each stage (`m` values are for phones). Keep text out of the stage boxes when editing the layout. The noodle-lift box is "open" on computers (`open` in `src/stages.js`): the bowl stays in it, but the raised chopsticks may reach toward the top and right edges of the screen, where that layout has no text. That keeps the bowl close to its first-screen size there.
- **Overlap check (dev only)**: with `npm run dev` open, run `await __auditText()` in the browser console (after the preloader has gone). It scrolls the whole page and lists any text the bowl covers, any text inside a stage box, and any spot where the bowl leaves its box. It should report `covered: 0` at every screen size. It is left out of the production build. Last checked at 360×640, 390×844, 768×1024, 1024×768, 1280×660, 1440×900 and 1920×1080.

## Brand

| Name | Hex |
| --- | --- |
| Branding red | `#ED1B24` |
| Primary | `#B81D23` |
| White | `#FAFAFA` |
| Gray | `#646464` |
| Dark gray | `#333333` |
| Black | `#000000` |

Fonts: Dela Gothic One (headings in capitals, giant words and kanji) and LINE Seed JP (everything else, in 400 and 800). Both are free under the SIL Open Font License. Both are Japanese typefaces, so the English and Japanese text share one style. A few labels pair a Japanese ramen-shop word with English (スープ The broth, お品書き The menu, アクセス Visit us), and each dish shows its Japanese name. The fonts have no ₹ sign, so it is drawn from the body font and thickened (`.rs`).

## Content to confirm with the client

- Menu slides (`index.html`, the `.slide` blocks): each category shows "From ₹200" as a placeholder starting price. Replace it with real dishes and prices when available.
- Hours: 6:00 PM – 1:00 AM, as given by the owner. The data for Google (`vite.config.js`) lists them for all seven days, as the Google listing does; change it there if there is a weekly closing day.
- The 3D bowl is modelled on a reference photo from the owner: curly noodles in amber broth with shredded chicken, bok choy, jammy egg halves, jalapeño, cilantro, spring onion and sautéed onion. Adjust the labels in `index.html` if the house bowl differs.
- Rating (4.2 on Google) comes from the Google listing as of December 2026.
- Phone orders: the site says "Call us", not "Call to order", until the owner confirms they take orders by phone.
- The link-preview image (`public/og-image.jpg`) is the site's own 3D bowl and slogan.
- Menu photos (`public/img/menu/`) are stock photos, and the page says they show the style of each dish. They are free for commercial use under the [Unsplash License](https://unsplash.com/license). Swap them for the restaurant's own food photos when available (same file names; 720×540 and 400×300 WebP). Credits:
  - Ramen Bowls: [Zulfahmi Al Ridhawi](https://unsplash.com/photos/delicious-ramen-bowl-with-various-toppings-i9CTW2YcyfQ)
  - Katsu Rice Bowls: [Stefen Tan](https://unsplash.com/photos/fried-dish-on-round-black-plate-_sfMD-OhFR8)
  - Korean Glazed: [Jim Sosengphet](https://unsplash.com/photos/a-plate-of-food-that-is-sitting-on-a-table-CgXEzyC2fNA)
  - Late-Night Ramen: [Saranjeet Singh](https://unsplash.com/photos/a-person-holding-a-wooden-spoon-full-of-noodles-YAHJhhjD3lo)
  - Full Menu: [Borzoo Moazami](https://unsplash.com/photos/person-holding-black-iphone-5-taking-photo-of-moon-RMCHhAxXbWE)
