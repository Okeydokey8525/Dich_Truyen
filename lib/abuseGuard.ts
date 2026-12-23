// Đợt 16: chống phá cho các API công khai.
// 1) Chữ ký bản dịch: /api/translate-text ký từng câu dịch theo trang (mã trang + ngôn ngữ đích + câu).
//    /api/page-cache chỉ lưu trang khi mọi ô dịch là một phần của câu có chữ ký hợp lệ, nên không ai
//    ghi được chữ tùy ý vào cache chung. Khóa ký lấy từ READORA_SIGNING_SECRET, không có thì dùng token Redis
//    (cache trang chỉ chạy khi có Redis, nên luôn có khóa khi cần).
// 2) Giới hạn lượt theo IP: đếm trong Redis theo cửa sổ cố định; không có Redis thì đếm trong bộ nhớ của máy chủ.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { runPipeline } from "@/lib/sharedStore";

const signingSecret = () =>
  process.env.READORA_SIGNING_SECRET || process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

export const canSignTranslations = () => Boolean(signingSecret());

const digest = (identity: string, target: string, text: string) =>
  createHmac("sha256", signingSecret()).update(`v1\n${identity}\n${target}\n${text}`).digest("base64url").slice(0, 22);

export function signTranslation(identity: string, target: string, text: string) {
  return canSignTranslations() ? digest(identity, target, text) : undefined;
}

const sameSignature = (left: string, right: string) => {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
};

// Trình duyệt có thể tách một câu thành nhiều khung (10F) và đổi dấu ngoặc kép; so sánh sau khi bỏ khoảng trắng và dấu ngoặc.
const comparable = (text: string) => text.normalize("NFC").replace(/[\s"'“”‘’«»「」『』]+/gu, "");

export function verifySignedTexts(
  identity: string,
  target: string,
  signed: unknown,
  texts: string[],
): { ok: true } | { ok: false; reason: string } {
  if (!canSignTranslations()) return { ok: false, reason: "no-secret" };
  if (texts.length === 0) return { ok: true };
  if (!Array.isArray(signed) || signed.length === 0 || signed.length > 200) return { ok: false, reason: "missing-signatures" };
  const trusted: string[] = [];
  for (const item of signed) {
    if (!item || typeof item !== "object") return { ok: false, reason: "bad-signature" };
    const { t, s } = item as { t?: unknown; s?: unknown };
    if (typeof t !== "string" || typeof s !== "string" || t.length > 4000 || !sameSignature(digest(identity, target, t), s)) {
      return { ok: false, reason: "bad-signature" };
    }
    trusted.push(comparable(t));
  }
  const unsigned = texts.find((text) => {
    const value = comparable(text);
    return value.length > 0 && !trusted.some((source) => source.includes(value));
  });
  return unsigned === undefined ? { ok: true } : { ok: false, reason: "unsigned-text" };
}

// Link/tên miền trong bản dịch: bản dịch thật hầu như không có (dòng quảng cáo nhóm dịch đã bị lọc trước khi dịch).
const LINK = /https?:\/\/|www\.|\b[a-z0-9-]{2,}\.(?:com|net|org|io|xyz|vn|me|cc|top|site|online|link|info|club|ru|tk|gg)\b/i;
export const containsLink = (text: string) => LINK.test(text);

export function clientIp(request: NextRequest) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

export const ipTag = (request: NextRequest) => createHash("sha1").update(clientIp(request)).digest("hex").slice(0, 16);

const memory = new Map<string, { count: number; until: number }>();

// Trả { ok: false, retryAfter } khi IP vượt `limit` lượt trong `windowSeconds` giây.
export async function rateLimit(request: NextRequest, bucket: string, limit: number, windowSeconds = 60) {
  const now = Date.now();
  const windowIndex = Math.floor(now / (windowSeconds * 1000));
  const retryAfter = Math.max(1, Math.ceil(((windowIndex + 1) * windowSeconds * 1000 - now) / 1000));
  const key = `rl:v1:${bucket}:${ipTag(request)}:${windowIndex}`;
  const items = await runPipeline([["INCR", key], ["EXPIRE", key, windowSeconds + 5]]);
  let count = typeof items?.[0]?.result === "number" ? items[0].result : NaN;
  if (!Number.isFinite(count)) {
    const entry = memory.get(key);
    count = (entry?.count ?? 0) + 1;
    memory.set(key, { count, until: now + windowSeconds * 1000 });
    if (memory.size > 5000) for (const [stale, value] of memory) if (value.until < now) memory.delete(stale);
  }
  return { ok: count <= limit, retryAfter, count };
}

export const tooManyRequests = (retryAfter: number) =>
  Response.json(
    { error: "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút." },
    { status: 429, headers: { "Retry-After": String(retryAfter), "Cache-Control": "no-store" } },
  );
