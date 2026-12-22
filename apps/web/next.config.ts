import path from "node:path";
import { loadEnvConfig } from "@next/env";
import type { NextConfig } from "next";

// Переменные окружения хранятся в корне монорепозитория (.env.local),
// чтобы Next.js, скрипты и Supabase CLI использовали одну конфигурацию.
const monorepoRoot = path.resolve(process.cwd(), "..", "..");
// К этому моменту Next.js уже прочитал окружение apps/web и запомнил результат:
// без forceReload вызов ничего не загрузит.
loadEnvConfig(monorepoRoot, process.env.NODE_ENV !== "production", console, true);

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  typedRoutes: true,
  poweredByHeader: false,
  // Supabase Auth в конфигурации использует 127.0.0.1, разрешаем HMR с этого адреса.
  allowedDevOrigins: ["127.0.0.1"],
  transpilePackages: ["@flowforge/contracts", "@flowforge/node-catalog", "@flowforge/engine"],
  turbopack: {
    root: monorepoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async redirects() {
    return [{ source: "/", destination: "/dashboard", permanent: false }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
