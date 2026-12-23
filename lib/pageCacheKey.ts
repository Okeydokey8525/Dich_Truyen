// Nhận diện một trang truyện để cache bản dịch cả trang (đợt 4B). Dùng chung cho trình duyệt và server.
// Chỉ trang từ nguồn có link ảnh cố định mới cache: MangaDex (/data/<hash>/<file>) và Rawkuma.
// Ảnh người dùng tự tải lên (blob:, data:) không bao giờ được cache.

export type Rect = { x: number; y: number; width: number; height: number };
// Một ô dịch đã lưu: tọa độ theo pixel ảnh gốc, chữ gốc + bản dịch (không lưu màu, miếng vá).
export type CachedOverlay = Rect & {
  ocrText: string;
  translatedText: string;
  opaqueBackground?: boolean;
  backgroundTone?: "light" | "dark";
  textBox?: Rect;
  textBoxes?: Rect[];
  splitGroup?: string;
};
export type CachedPage = { width: number; height: number; overlays: CachedOverlay[] };

export const PAGE_CACHE_VERSION = "v8";

const RAWKUMA_HOSTS = new Set(["cdn.rawkuma.com", "rawkuma.net", "www.rawkuma.net"]);

const unwrapProxy = (value: string) => {
  if (!value.startsWith("/api/image-proxy?")) return value;
  const inner = new URLSearchParams(value.slice(value.indexOf("?") + 1)).get("url");
  return inner ?? "";
};

// Trả mã trang ổn định (không phụ thuộc máy chủ MangaDex@Home cấp link), hoặc null nếu không cache được.
export function pageIdentityFromImageUrl(imageUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(unwrapProxy(imageUrl));
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;

  if (url.hostname.endsWith(".mangadex.network") || url.hostname === "uploads.mangadex.org") {
    // Link at-home có thể kèm token: /<token>/data/<hash>/<file>; chỉ giữ phần sau token.
    const match = url.pathname.match(/\/(data|data-saver)\/([a-f0-9]{32})\/([\w.-]{1,200})$/i);
    return match ? `md:${match[1]}/${match[2]}/${match[3]}` : null;
  }
  if (RAWKUMA_HOSTS.has(url.hostname) && url.pathname.length <= 300) {
    return `rk:${url.hostname}${url.pathname}`;
  }
  return null;
}
