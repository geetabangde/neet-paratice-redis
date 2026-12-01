import type { NextConfig } from "next";

// Plain safety headers on every page. They stop the browser guessing file types, stop other sites from putting this one in a
// frame (clickjacking), limit what is sent in the Referer header, and keep the camera, microphone and location switched off.
// A Content-Security-Policy is not here yet: it needs a per-request nonce, which has to be set up together with cacheComponents.
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  // Only over HTTPS, so it is sent on the live site but not on http://localhost
  ...(process.env.NODE_ENV === "production" ? [{ key: "Strict-Transport-Security", value: "max-age=15552000; includeSubDomains" }] : []),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
