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

function seo(mode) {
  const url = siteUrl(mode);
  const abs = (path) => (url ? url + path : base + path.slice(1));
  return {
    name: 'ramen-house-seo',
    transformIndexHtml(html, ctx) {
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
          addressCountry: 'IN',
        },
        hasMap: MAPS,
        sameAs: ['https://www.instagram.com/ramenhouseindia/', MAPS],
        image: abs('/og-image.jpg'),
        ...(url && { url: url + '/' }),
      };
      const tags = [
        { tag: 'meta', attrs: { property: 'og:image', content: abs('/og-image.jpg') } },
        { tag: 'meta', attrs: { property: 'og:image:width', content: '1200' } },
        { tag: 'meta', attrs: { property: 'og:image:height', content: '630' } },
        { tag: 'meta', attrs: { property: 'og:image:alt', content: 'A bowl of ramen with chicken, egg and spring onion' } },
        { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' } },
        { tag: 'script', attrs: { type: 'application/ld+json' }, children: JSON.stringify(restaurant) },
      ];
      if (url) {
        tags.unshift(
          { tag: 'link', attrs: { rel: 'canonical', href: url + '/' } },
          { tag: 'meta', attrs: { property: 'og:url', content: url + '/' } },
        );
      }
      return [...preload, ...tags].map((t) => ({ ...t, injectTo: 'head' }));
    },
    generateBundle() {
      if (!url) {
        this.warn('SITE_URL is not set: sitemap.xml, the canonical link and og:url were left out. See README.');
      }
      const robots = ['User-agent: *', 'Allow: /', ...(url ? ['', `Sitemap: ${url}/sitemap.xml`] : [])].join('\n') + '\n';
      this.emitFile({ type: 'asset', fileName: 'robots.txt', source: robots });
      if (!url) return;
      // One page: the sections (#menu, #visit, ...) are parts of it, not separate pages.
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${url}/</loc>
    <lastmod>${new Date().toISOString().slice(0, 10)}</lastmod>
  </url>
</urlset>
`;
      this.emitFile({ type: 'asset', fileName: 'sitemap.xml', source: sitemap });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base,
  plugins: [seo(mode)],
  build: {
    // three.js is one ~520 kB file of its own; it now loads alongside the page, not before it.
    chunkSizeWarningLimit: 650,
  },
}));
