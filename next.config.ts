import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Development uses Turbopack. The production webpack build shares the same
  // Next.js buildId between the browser, the server and the version endpoint.
  turbopack: {},
  webpack(config, { buildId, dev, webpack }) {
    config.plugins.push(new webpack.DefinePlugin({
      "process.env.POIMEN_BUILD_ID": JSON.stringify(dev ? "dev" : buildId.slice(0, 12)),
    }));
    return config;
  },
  allowedDevOrigins: ['192.168.1.21', 'localhost:3000'],
  poweredByHeader: false,
  async headers() {
    return [{ source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
      // Allow same-origin call pages to request media; browser consent still applies.
      { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
    ] }, {
      source: "/sw.js",
      headers: [{ key: "Cache-Control", value: "no-store, must-revalidate" }],
    }, {
      source: "/manifest.webmanifest",
      headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
    }, {
      source: "/brand/:path*",
      headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
    }, {
      source: "/apple-icon.png",
      headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
    }, {
      source: "/icon.svg",
      headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
    }, {
      source: "/favicon.ico",
      headers: [{ key: "Cache-Control", value: "no-cache, must-revalidate" }],
    }];
  },
};

export default nextConfig;
