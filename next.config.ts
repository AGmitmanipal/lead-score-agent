import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep Node built-in sqlite out of client/edge bundling
  serverExternalPackages: ["node:sqlite"],
};

export default nextConfig;
