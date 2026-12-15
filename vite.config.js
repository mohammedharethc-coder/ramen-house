import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';

// The site's public address (for example https://ramenhouse.in), used for the canonical link,
// link previews on WhatsApp/Instagram/Google, sitemap.xml and robots.txt.
// Set SITE_URL in a .env file or in the host's settings. Vercel and Netlify builds fill it in
// on their own. Without it the build still works, but leaves the absolute links out.
function siteUrl(mode) {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const raw =
    env.SITE_URL ||
    (env.VERCEL_PROJECT_PRODUCTION_URL && `https://${env.VERCEL_PROJECT_PRODUCTION_URL}`) ||
    (env.NETLIFY && env.URL) ||
    '';
  return raw.replace(/\/+$/, '');
}

const MAPS = 'https://maps.google.com/?cid=12399945402458445863'; // the restaurant's Google Maps listing

// The folder the site is served from: '/' on its own domain, '/ramen-house/' on
// <account>.github.io/ramen-house. The GitHub Pages workflow sets BASE_PATH.
const base = (process.env.BASE_PATH || '/').replace(/\/*$/, '/');

// Content-Security-Policy: the browser runs and loads only what this site ships, plus the
// Google map (only once the visitor asks for it). Anything injected into the page (script, style, image, form, frame) is refused.
// It sits in a <meta> tag because GitHub Pages can't send headers. Builds only: the dev
// server needs inline styles and a websocket.
function security() {
  return {
    name: 'ramen-house-security',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const inline = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)]
          .map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
        const policy = [
          "default-src 'none'",
          "script-src 'self'",
          ["style-src 'self'", ...inline].join(' '),
          "img-src 'self' data:",
          "font-src 'self'",
          "connect-src 'self'",
          'frame-src https://maps.google.com https://www.google.com',
          "base-uri 'none'",
          "form-action 'none'",
          "require-trusted-types-for 'script'", // writing HTML from script (innerHTML) is refused
        ].join('; ');
        // First thing after the charset: a policy only covers what comes after it.
        const charset = '<meta charset="UTF-8" />';
        if (!html.includes(charset)) throw new Error('Content-Security-Policy: charset tag not found');
        return html.replace(charset, `${charset}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}

// Every menu photo used in index.html, in its large size.
const photos = () => [...new Set(readFileSync('index.html', 'utf8').match(/\/img\/menu\/[\w-]+-720\.webp/g))];

const LEGAL = ['privacy.html', 'terms.html'];

function seo(mode) {
  const url = siteUrl(mode);
  const abs = (path) => (url ? url + path : base + path.slice(1));
  return {
    name: 'ramen-house-seo',
    transformIndexHtml(html, ctx) {
      const page = ctx.path.replace(/^.*\/|index\.html$/g, ''); // '' for the home page
      if (page === '404.html') return undefined; // not a page for search engines
      const share = [
        ...(url ? [
          { tag: 'link', attrs: { rel: 'canonical', href: `${url}/${page}` } },
          { tag: 'meta', attrs: { property: 'og:url', content: `${url}/${page}` } },
        ] : []),
        { tag: 'meta', attrs: { property: 'og:image', content: abs('/og-image.jpg') } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { property: 'og:image:alt', content: '3D bowl of ramen on a red circle, with the words Where Noodles Meet Soul' } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
      ];
      if (page) return share.map((t) => ({ ...t, injectTo: 'head' })); // privacy, terms
      // Start downloading the 3D bowl together with the page script, not after it.
      const preload = Object.values(ctx.bundle || {})
        .filter((c) => c.type === 'chunk' && c.name === 'RamenScene')
        .map((c) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: base + c.fileName } }));
      const restaurant = {
        '@context': 'https://schema.org',
        '@type': 'Restaurant',
        name: 'Ramen House',
        alternateName: 'Ramen House Thane',
        slogan: 'Where Noodles Meet Soul',
        description: 'Steaming ramen, katsu rice bowls and Korean glazed bites in Mumbra, Thane.',
        servesCuisine: ['Ramen', 'Japanese', 'Korean', 'Asian'],
        priceRange: 'From ₹200',
        telephone: '+91 84229 66529',
        address: {
          '@type': 'PostalAddress',
          streetAddress: 'Shop No. 27, MM Valley Complex, Central Heights',
          addressLocality: 'Mumbra, Thane',
          addressRegion: 'Maharashtra',
          postalCode: '400612',
          addressCountry: 'IN',
        },
        geo: { '@type': 'GeoCoordinates', latitude: 19.1740252, longitude: 73.030411 },
        openingHoursSpecification: {
          '@type': 'OpeningHoursSpecification',
          dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
          opens: '18:00',
          closes: '01:00', // after midnight, so the next day
        },
        hasMap: MAPS,
        sameAs: ['https://www.instagram.com/ramenhouseindia/', MAPS],
        image: abs('/og-image.jpg'), // the menu photos are stock images, so they are not listed as the restaurant's
        ...(url && { '@id': url + '/#restaurant', url: url + '/', hasMenu: url + '/#menu' }),
      };
      const data = { tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(restaurant) };
      return [...preload, ...share, data].map((t) => ({ ...t, injectTo: 'head' }));
    },
    generateBundle() {
      if (!url) {
        this.warn('SITE_URL is not set: sitemap.xml, the canonical link and og:url were left out. See README.');
      }
      const robots = ['User-agent: *', 'Allow: /', ...(url ? ['', `Sitemap: ${url}/sitemap.xml`] : [])].join('\n') + '\n';
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots });
      if (!url) return;
      // The home page's sections (#menu, #visit, ...) are parts of it, not separate pages.
      // The photos are listed too, so Google Images can find them.
      const images = photos().map((p) => `\n    <image:image><image:loc>${url}${p}</image:loc></image:image>`).join('');
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>${url}/</loc>
    <lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>${images}
  </url>
${LEGAL.map((f) => `  <url><loc>${url}/${f}</loc></url>`).join('\n')}
</urlset>
`;
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base,
  plugins: [seo(mode), security()],
  build: {
    rolldownOptions: { input: { main: 'index.html', 404: '404.html', privacy: 'privacy.html', terms: 'terms.html' } },
    // three.js is one ~520 kB file of its own; it now loads alongside the page, not before it.
    chunkSizeWarningLimit: 650,
  },
}));
