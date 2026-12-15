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

The build then writes `sitemap.xml`, `robots.txt` (pointing to the sitemap), the canonical link, `og:url` and the share image's full address. On Vercel and Netlify the address is filled in automatically if `SITE_URL` is missing. Without any address the build still works but leaves those out and prints a warning. This is set up in `vite.config.js`, which also adds Google's "Restaurant" structured data (name, address, map position, phone, cuisine, photos, Instagram, Maps listing) and lists every menu photo in the sitemap for Google Images. `404.html` is the page shown for addresses that don't exist.

Every section has its own link: `/#broth`, `/#bowl`, `/#menu`, `/#slurp`, `/#numbers`, `/#visit`. Opening one scrolls to that section once the page has loaded, the menu links update the address bar, and Back works. The map and "Get directions" open the restaurant's own Google Maps listing (`maps.google.com/?cid=12399945402458445863`, "Ramen House Thane").

## Security

- **Content-Security-Policy** (`security()` in `vite.config.js`, builds only): the browser runs and loads only the site's own files plus the Google map. Adding a new outside service (analytics, a chat or booking widget, another embed) needs its address added there, or the browser will block it. Writing HTML from script (`innerHTML`) is refused too; build elements instead.
- **Framing**: GitHub Pages can't send the header that forbids other sites from framing the page, so `src/main.js` covers the page with a link to the real site when it is framed.
- **Section links**: the part after `#` in the address is only accepted as the name of a section.
- **Deploys**: the GitHub Actions are pinned to exact commits, each job has only the access it needs, and npm packages can't run install scripts. Run `npm audit` now and then.

## Speed

- three.js (the 3D bowl) is a separate file that downloads alongside the page and is built in small steps behind the preloader, so the page never freezes for long while loading. The preloader counts real progress and opens as soon as fonts and the bowl are ready (at most 3.5 s; on a very slow connection the bowl pops in when it arrives).
- The 3D canvas draws at most ~3.7 million pixels a frame and lowers its resolution by itself on devices that can't hold 45 fps. Nothing of the bowl is drawn while it is off screen (menu, numbers).
- Fonts are self-hosted and trimmed to the characters the site uses (46 kB for all four files). Run `npm run fonts` after adding new Japanese text or symbols, or they will show in a fallback font.
- Menu photos are lazy-loaded WebP in two sizes; the Google Map only loads when the Visit section comes near.

## How it's built

- **Three.js**: the ramen bowl is a procedural 3D model (`src/scene/RamenScene.js`). Textures are drawn in code (`src/scene/textures.js`), so there are no model files to load.
- **GSAP ScrollTrigger + Lenis**: smooth scrolling and the scroll animations (`src/main.js`).
- **Bowl stages**: each section that shows the bowl has an empty `data-stage` box in `index.html`, sized in `src/style.css`. The bowl fits itself inside the box that is in view and hops to the next box instead of sliding across text, so text never sits under it. `src/stages.js` sets the tilt, size limit and scroll effects for each stage (`m` values are for phones). Keep text out of the stage boxes when editing the layout. The noodle-lift box is "open" on computers (`open` in `src/stages.js`): the bowl stays in it, but the raised chopsticks may reach toward the top and right edges of the screen, where that layout has no text. That keeps the bowl close to its first-screen size there.
- **Overlap check (dev only)**: with `npm run dev` open, run `await __auditText()` in the browser console (after the preloader has gone). It scrolls the whole page and lists any text the bowl covers, any text inside a stage box, and any spot where the bowl leaves its box. It should report `covered: 0` at every screen size. It is left out of the production build.

## Brand

| Name | Hex |
| --- | --- |
| Branding red | `#ED1B24` |
| Primary | `#B81D23` |
| White | `#FAFAFA` |
| Gray | `#646464` |
| Dark gray | `#333333` |
| Black | `#000000` |

Fonts: Dela Gothic One (headings, numbers and kanji) and Zen Kaku Gothic New (body). Both are Japanese typefaces, so the English and Japanese text share one style. Section labels pair a Japanese ramen-shop word with English (スープ The broth, 具 What goes in, お品書き The menu, 啜る The ritual, 店 House notes, アクセス Visit us).

## Content to confirm with the client

- Menu cards (`index.html`, the `.dish` cards): each category shows "From ₹200" as a placeholder starting price. Replace it with real dishes and prices when available.
- Hours: 12:00 PM – 11:00 PM, confirmed by the owner. The data for Google (`vite.config.js`) lists them for all seven days, as the Google listing does; change it there if there is a weekly closing day.
- The 3D bowl is modelled on a reference photo from the owner: curly noodles in amber broth with shredded chicken, bok choy, jammy egg halves, jalapeño, cilantro, spring onion and sautéed onion. Adjust the labels in `index.html` if the house bowl differs.
- Rating (4.2 on Google) comes from the Google listing as of December 2026.
- Menu card photos (`public/img/menu/`) and the link-preview image (`public/og-image.jpg`) are stock photos, free for commercial use under the [Unsplash License](https://unsplash.com/license). Swap them for the restaurant's own food photos when available (same file names; 720×540 and 400×300 WebP, and 1200×630 JPG for the preview). Credits:
  - Ramen Bowls and link preview: [Zulfahmi Al Ridhawi](https://unsplash.com/photos/delicious-ramen-bowl-with-various-toppings-i9CTW2YcyfQ)
  - Katsu Rice Bowls: [Stefen Tan](https://unsplash.com/photos/fried-dish-on-round-black-plate-_sfMD-OhFR8)
  - Korean Glazed: [Jim Sosengphet](https://unsplash.com/photos/a-plate-of-food-that-is-sitting-on-a-table-CgXEzyC2fNA)
  - Lunch Till Late: [Saranjeet Singh](https://unsplash.com/photos/a-person-holding-a-wooden-spoon-full-of-noodles-YAHJhhjD3lo)
  - Full Menu: [Borzoo Moazami](https://unsplash.com/photos/person-holding-black-iphone-5-taking-photo-of-moon-RMCHhAxXbWE)
