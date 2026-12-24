import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false, // its button sat on top of the timer's Pause; errors still show
  // The sign-in check cuts request bodies at 10 MB; a slow chorus sent to the transcriber is larger
  experimental: { proxyClientMaxBodySize: '40mb' },
};

export default nextConfig;
