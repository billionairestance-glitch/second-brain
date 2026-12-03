import type { NextConfig } from "next";

// Static export for GitHub Pages. PAGES_BASE_PATH is set by the Pages workflow ("/second-brain");
// local dev runs at the root. Cache Components / partial prefetching are not supported with export.
const basePath = process.env.PAGES_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
