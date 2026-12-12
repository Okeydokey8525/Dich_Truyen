import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Đợt 9A: Next 16 mặc định giữ kết quả Turbopack của `next build` trong .next/cache và Vercel khôi phục
  // thư mục này giữa các lần build. Bản build trên Vercel ngày 12/12/2026 ra JS mới nhưng CSS Tailwind
  // cũ (thiếu bg-surface, data-theme…) → đầu trang/menu trong suốt, nút Sáng không có tác dụng.
  // Tắt cache build để mỗi lần build biên dịch lại CSS từ app/globals.css (build chậm hơn một chút).
  experimental: { turbopackFileSystemCacheForBuild: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "Cross-Origin-Embedder-Policy", value: "credentialless" },
        ],
      },
    ];
  },
  serverExternalPackages: ["@sparticuz/chromium"],
  outputFileTracingIncludes: {
    "/api/fetch-manga": [
      "./node_modules/@sparticuz/chromium/bin/**/*",
    ],
    "/api/fetch-text": [
      "./node_modules/@sparticuz/chromium/bin/**/*",
    ],
  },
};

export default nextConfig;
