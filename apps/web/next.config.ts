import type { NextConfig } from "next";

const apiPort = process.env.API_PORT || "4000";

const nextConfig: NextConfig = {
  transpilePackages: ["@virallens/shared"],
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `http://127.0.0.1:${apiPort}/api/:path*`,
      },
    ];
  },
};

export default nextConfig;
