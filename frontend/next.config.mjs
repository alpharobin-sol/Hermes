// The admin dashboard lives at admin.hermesagg.xyz: that host serves app/admin at its root. The main site never serves
// /admin. Locally, http://admin.localhost:3001 does the same.
const ADMIN_HOST = [{ type: 'host', value: 'admin\\..+' }]
const MAIN_HOST = [{ type: 'host', value: '(www\\.)?hermesagg\\.xyz' }]

/** @type {import('next').NextConfig} */
const nextConfig = {
  async rewrites() {
    return {
      beforeFiles: [
        { source: '/', has: ADMIN_HOST, destination: '/admin' },
        // Everything but Next's own files, the brand images, the protocol logos and pages already under /admin
        { source: '/:path((?!_next/|brand/|protocols/|admin(?:/|$)|favicon|robots\\.txt).*)', has: ADMIN_HOST, destination: '/admin/:path' },
      ],
    }
  },
  async redirects() {
    return [
      { source: '/admin', has: MAIN_HOST, destination: '/', permanent: false },
      { source: '/admin/:path*', has: MAIN_HOST, destination: '/', permanent: false },
      // The addresses app stores and wallets ask for
      { source: '/terms', has: MAIN_HOST, destination: '/docs/terms', permanent: true },
      { source: '/privacy', has: MAIN_HOST, destination: '/docs/privacy', permanent: true },
    ]
  },
  // The service worker must never be cached, so a new version reaches phones right away
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // No other site may frame Hermes, so none can lay a fake page over the deposit button
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // Never in a search engine, and no cache of a page that shows live controls
        source: '/:path*',
        has: ADMIN_HOST,
        headers: [
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
          { key: 'Cache-Control', value: 'no-store' },
        ],
      },
      {
        source: '/admin/:path*',
        headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow' }],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Content-Type', value: 'application/javascript; charset=utf-8' },
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        ],
      },
    ]
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [320, 420, 640, 768, 1024, 1280, 1536],
    imageSizes: [16, 24, 32, 48, 64, 96, 128, 256],
  },
}

export default nextConfig
