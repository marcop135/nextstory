import type { NextConfig } from "next";

import { DISCOVERY_LINK } from "./src/lib/discovery-links";

const isDev = process.env.NODE_ENV !== "production";
const matomo = "https://mt.marcopontili.com";
const turnstile = "https://challenges.cloudflare.com";

/**
 * App Router streams inline RSC payload scripts, so script-src keeps
 * 'unsafe-inline'. 'unsafe-eval' and the HMR socket are dev-only.
 * frame-ancestors lets the Storyblok Visual Editor embed preview pages, and
 * script-src admits its bridge script, which preview pages load from app.storyblok.com.
 * Cloudflare Turnstile on campaign forms needs its script and challenge iframe.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${matomo} ${turnstile} https://app.storyblok.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' data: blob: https://a.storyblok.com https://images.unsplash.com ${matomo}`,
  "font-src 'self'",
  `connect-src 'self' ${matomo}${isDev ? " ws: wss:" : ""}`,
  `frame-src 'self' ${turnstile}`,
  "frame-ancestors 'self' https://app.storyblok.com",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
  // Turnstile may open a challenge popup, so popups keep their opener.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  // UTM variants of a URL share one cache entry.
  { key: "No-Vary-Search", value: 'params=("utm_source" "utm_medium" "utm_campaign")' },
  { key: "Link", value: DISCOVERY_LINK },
];

const nextConfig: NextConfig = {
  // next dev would otherwise write AGENTS.md into the repo root.
  agentRules: false,
  experimental: { agentUpgrade: false },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "a.storyblok.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
        pathname: "/photo-*",
      },
    ],
  },
  async redirects() {
    return [
      { source: "/pricing", destination: "/", permanent: true },
      { source: "/de/pricing", destination: "/de", permanent: true },
    ];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      {
        source: "/matomo.js",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400" }],
      },
      {
        // Unhashed images in public/: cache for a day, then serve stale while revalidating.
        source: "/:file(icon-192|icon-512|icon-maskable-512|og).:ext(png|jpg)",
        headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
      },
    ];
  },
};

export default nextConfig;
