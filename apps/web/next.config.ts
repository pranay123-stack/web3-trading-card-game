import type { NextConfig } from 'next';

const config: NextConfig = {
  reactStrictMode: true,
  // The workspace packages ship TypeScript-built ESM; Next must compile them
  // rather than treat them as opaque node_modules.
  transpilePackages: ['@aetherforge/cards', '@aetherforge/engine', '@aetherforge/shared'],
  eslint: { ignoreDuringBuilds: false },
  typescript: { ignoreBuildErrors: false },
  /**
   * The API and the WebSocket both live on the server app. Proxying them
   * through Next in development means the browser only ever talks to one
   * origin, so cookies, CORS and the WS handshake all behave the same locally
   * as they do behind a single reverse proxy in production.
   */
  async rewrites() {
    const api = process.env.NEXT_PUBLIC_API_URL ?? 'http://127.0.0.1:4200';
    return [{ source: '/api/backend/:path*', destination: `${api}/api/:path*` }];
  },
  /**
   * `@wagmi/connectors` is a barrel: importing `injected` from it also pulls in
   * the Coinbase connector, which pulls in `@coinbase/cdp-sdk`, which
   * *optionally* imports a family of `@x402/*` packages behind a guarded
   * dynamic import. The guard works at runtime, but the bundler still resolves
   * the specifiers statically and fails the build.
   *
   * Ignoring the whole `@x402/` namespace tells webpack those modules
   * legitimately do not exist, so the guarded import takes its failure branch —
   * exactly as its author intended when the packages are absent. Matching the
   * namespace rather than listing specifiers means a new one appearing in a
   * future release does not break the build again.
   */
  webpack: (config, { webpack }) => {
    config.plugins.push(new webpack.IgnorePlugin({ resourceRegExp: /^@x402\// }));
    return config;
  },

  headers: async () => [
    {
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ],
    },
  ],
};

export default config;
