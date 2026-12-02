import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // The export script names each model after its content hash, so a cached copy is never stale.
        source: "/models/:dir/:file(model-[0-9a-f]{12}\\.onnx)",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
};

export default nextConfig;
