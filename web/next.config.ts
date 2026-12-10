import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(self)" },
];

const nextConfig: NextConfig = {
  // Self-contained server bundle for Docker deployment on the demo VPS.
  output: "standalone",
  poweredByHeader: false,
  experimental: {
    // Uploads pass through the /api rewrite, which buffers at most 10 MB by default. Documents
    // can be 10 MB plus the multipart wrapping; the API itself refuses anything over 10 MB.
    proxyClientMaxBodySize: "11mb",
  },
  reactStrictMode: true,
  async headers() {
    // A nonce-based Content Security Policy is added in M9 (hardening).
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    // The browser calls the API through this site, so the session cookie is first-party.
    // Only the API's own route prefixes are forwarded; the development outbox is not.
    const apiUrl = process.env.API_URL ?? "http://localhost:4000";
    return API_PREFIXES.map((prefix) => ({
      source: `/api/${prefix}/:path*`,
      destination: `${apiUrl}/${prefix}/:path*`,
    }));
  },
};

const API_PREFIXES = ["auth", "me", "admin", "operator", "listings", "data-editor", "insights"];

export default nextConfig;
