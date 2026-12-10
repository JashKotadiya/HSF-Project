import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
  // The message push service worker must never be served stale.
  async headers() {
    return [
      {
        source: "/message-push-sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },

  // Volunteer pages were consolidated into /projects; keep old links working.
  async redirects() {
    return [
      { source: "/login", destination: "/", permanent: false },
      { source: "/signup", destination: "/", permanent: false },
      { source: "/volunteer/dashboard", destination: "/volunteer/projects", permanent: false },
      { source: "/volunteer/discover", destination: "/projects", permanent: false },
      { source: "/volunteer/discover/jobs/:id", destination: "/projects/:id", permanent: false },
      { source: "/dashboard", destination: "/nonprofit/dashboard", permanent: false },
    ];
  },
};

export default nextConfig;
