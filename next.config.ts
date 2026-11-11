import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Permite enviar imagens pelo editor de posts (até ~10 imagens).
    serverActions: { bodySizeLimit: "40mb" },
  },
};

export default nextConfig;
