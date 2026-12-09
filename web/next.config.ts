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
  reactStrictMode: true,
  async headers() {
    // A nonce-based Content Security Policy is added in M9 (hardening).
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
