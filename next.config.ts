import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Permite enviar imagens e vídeos (Reels até 300 MB) pelo editor de posts.
    serverActions: { bodySizeLimit: "320mb" },
  },
};

export default nextConfig;
