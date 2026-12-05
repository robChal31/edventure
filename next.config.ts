import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Arena's forwarded dev preview serves app assets from this origin.
  allowedDevOrigins: ["*.e2b.app"],
};

export default nextConfig;
