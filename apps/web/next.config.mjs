import nextEnv from "@next/env";
import { fileURLToPath } from "node:url";

const workspace = fileURLToPath(new URL("../../", import.meta.url));
nextEnv.loadEnvConfig(workspace);

export default {
  outputFileTracingRoot: workspace,
  async redirects() {
    return ["/groups/:path*", "/nearby", "/threads/:path*", "/admin/:path*"].map(source => ({
      source, destination: "/", permanent: false
    }));
  },
  async rewrites() {
    if (process.env.VERCEL === "1") return [];
    const api = `http://127.0.0.1:${process.env.API_PORT ?? 3001}`;
    return [
      { source: "/api/v1/:path*", destination: `${api}/api/v1/:path*` },
      { source: "/socket.io", destination: `${api}/socket.io` }
    ];
  },
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" }
      ]
    }];
  }
};
