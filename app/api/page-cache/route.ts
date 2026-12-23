import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { PAGE_CACHE_VERSION, pageIdentityFromImageUrl, type CachedOverlay, type CachedPage, type Rect } from "@/lib/pageCacheKey";
import { getMany, isSharedStoreEnabled, runPipeline, setMany } from "@/lib/sharedStore";
import { containsLink, ipTag, rateLimit, tooManyRequests, verifySignedTexts } from "@/lib/abuseGuard";
import { normalizeSeriesId, seriesDialogueVersion } from "@/lib/seriesDialogue";

// Cache bản dịch cả trang (đợt 4B): người đầu tiên đọc trang thì Lens + dịch rồi lưu;
// người sau lấy lại vị trí khung chữ + bản dịch, bỏ qua Lens và Google Dịch.
// Chỉ lưu dữ liệu nhỏ (khoảng 3–5 KB/trang); màu nền và miếng vá xóa chữ do trình duyệt tự tính lại.

export const runtime = "nodejs";

// Đợt 10D: cache phân biệt bản dịch theo truyện và phiên bản bảng vai thoại.
const TTL_SECONDS = 90 * 24 * 60 * 60;
// Trang ghi công/quảng cáo được lưu rỗng, có hạn ngắn hơn bản dịch đầy đủ.
const EMPTY_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_BODY_BYTES = 64 * 1024;
const MAX_OVERLAYS = 80;
const MAX_TEXT_LENGTH = 1000;
const MAX_RECTS = 20;

const TARGETS = /^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/;

const cacheKey = (identity: string, target: string, series?: string) =>
  `pc:${PAGE_CACHE_VERSION}:${target}:${createHash("sha1")
    .update(JSON.stringify([identity, series ?? "", seriesDialogueVersion(series)])).digest("hex")}`;

const isNumberIn = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

const readRect = (value: unknown, width: number, height: number): Rect | null => {
  if (!value || typeof value !== "object") return null;
  const rect = value as Record<string, unknown>;
  // Cho lệch một chút ngoài mép ảnh (OCR đôi khi trả tọa độ âm/nhỉnh hơn).
  if (!isNumberIn(rect.x, -50, width + 50) || !isNumberIn(rect.y, -50, height + 50)) return null;
  if (!isNumberIn(rect.width, 0, width + 100) || !isNumberIn(rect.height, 0, height + 100)) return null;
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
};

const readText = (value: unknown) =>
  typeof value === "string" && value.trim() && value.length <= MAX_TEXT_LENGTH ? value : null;

// Chỉ nhận đúng các trường cần, đúng kiểu, trong giới hạn; sai một ô là bỏ cả trang.
const readPage = (body: Record<string, unknown>): CachedPage | null => {
  const { width, height, overlays } = body;
  if (!isNumberIn(width, 1, 20000) || !isNumberIn(height, 1, 60000)) return null;
  if (!Array.isArray(overlays) || overlays.length > MAX_OVERLAYS) return null;
  const result: CachedOverlay[] = [];
  for (const item of overlays) {
    if (!item || typeof item !== "object") return null;
    const raw = item as Record<string, unknown>;
    const box = readRect(raw, width, height);
    const ocrText = readText(raw.ocrText);
    const translatedText = readText(raw.translatedText);
    if (!box || !ocrText || !translatedText) return null;
    const overlay: CachedOverlay = { ...box, ocrText, translatedText };
    if (typeof raw.opaqueBackground === "boolean") overlay.opaqueBackground = raw.opaqueBackground;
    if (raw.backgroundTone === "light" || raw.backgroundTone === "dark") overlay.backgroundTone = raw.backgroundTone;
    if (raw.textBox !== undefined) {
      const textBox = readRect(raw.textBox, width, height);
      if (!textBox) return null;
      overlay.textBox = textBox;
    }
    if (raw.textBoxes !== undefined) {
      if (!Array.isArray(raw.textBoxes) || raw.textBoxes.length > MAX_RECTS) return null;
      const textBoxes = raw.textBoxes.map((rect) => readRect(rect, width, height));
      if (textBoxes.some((rect) => !rect)) return null;
      overlay.textBoxes = textBoxes as Rect[];
    }
    if (raw.splitGroup !== undefined) {
      if (typeof raw.splitGroup !== "string" || !/^[\w:.-]{1,96}$/.test(raw.splitGroup)) return null;
      overlay.splitGroup = raw.splitGroup;
    }
    result.push(overlay);
  }
  return { width, height, overlays: result };
};

const parseIdentity = (image: unknown, target: unknown) => {
  if (typeof image !== "string" || image.length > 2000) return null;
  if (typeof target !== "string" || !TARGETS.test(target)) return null;
  return pageIdentityFromImageUrl(image);
};

const parseRequest = (image: unknown, target: unknown, series?: string) => {
  const identity = parseIdentity(image, target);
  return identity ? cacheKey(identity, target as string, series) : null;
};

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const series = normalizeSeriesId(params.get("series"));
  const key = parseRequest(params.get("image"), params.get("target"), series);
  if (!key) return NextResponse.json({ error: "Trang không cache được" }, { status: 400 });
  if (params.get("v") !== PAGE_CACHE_VERSION || params.get("dialogue") !== seriesDialogueVersion(series)) {
    return NextResponse.json({ hit: false }, { headers: { "Cache-Control": "no-store" } });
  }
  if (!isSharedStoreEnabled()) return NextResponse.json({ hit: false, enabled: false }, { headers: { "Cache-Control": "no-store" } });

  const value = (await getMany([key]))?.[0];
  if (!value) return NextResponse.json({ hit: false }, { headers: { "Cache-Control": "no-store" } });
  try {
    const page = JSON.parse(value) as CachedPage;
    // Bản lưu đầu tiên không bị ghi đè nên cho CDN của Vercel giữ 1 ngày: người sau không tốn lệnh Redis.
    return NextResponse.json({ hit: true, page }, {
      headers: { "Cache-Control": "public, max-age=0, s-maxage=86400, stale-while-revalidate=604800" },
    });
  } catch {
    return NextResponse.json({ hit: false }, { headers: { "Cache-Control": "no-store" } });
  }
}

// Đợt 16: mỗi trang dịch xong gửi một lần; 60/phút là dư cho người đọc thật.
const SAVES_PER_MINUTE = 60;

export async function POST(request: NextRequest) {
  const limit = await rateLimit(request, "page-cache", SAVES_PER_MINUTE);
  if (!limit.ok) return tooManyRequests(limit.retryAfter);
  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ error: "Dữ liệu quá lớn" }, { status: 413 });
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON không hợp lệ" }, { status: 400 });
  }
  const series = normalizeSeriesId(body.series);
  const key = parseRequest(body.image, body.target, series);
  const page = key ? readPage(body) : null;
  if (!key || !page) return NextResponse.json({ error: "Dữ liệu trang không hợp lệ" }, { status: 400 });
  if (body.v !== PAGE_CACHE_VERSION || body.dialogue !== seriesDialogueVersion(series)) return NextResponse.json({ saved: false });
  if (!isSharedStoreEnabled()) return NextResponse.json({ saved: false, enabled: false });

  // Đợt 16: mọi câu dịch phải đến từ /api/translate-text cho đúng trang này (có chữ ký), và không chứa link.
  const identity = parseIdentity(body.image, body.target)!;
  const texts = page.overlays.map((overlay) => overlay.translatedText);
  if (texts.some(containsLink)) return NextResponse.json({ saved: false, reason: "link" }, { status: 422 });
  const check = verifySignedTexts(identity, body.target as string, body.signed, texts);
  if (!check.ok) {
    console.warn("[page-cache] từ chối lưu:", check.reason, identity.slice(0, 60));
    return NextResponse.json({ saved: false, reason: check.reason }, { status: 422 });
  }
  // Trang rỗng (ghi công/quảng cáo) không có câu nào để ký: chỉ lưu khi 2 IP khác nhau cùng báo rỗng,
  // để một người không xóa được bản dịch của hàng loạt trang.
  if (page.overlays.length === 0) {
    const voteKey = `${key}:empty`;
    const votes = await runPipeline([["SADD", voteKey, ipTag(request)], ["EXPIRE", voteKey, EMPTY_TTL_SECONDS], ["SCARD", voteKey]]);
    const voters = Number(votes?.[2]?.result ?? 0);
    if (voters < 2) return NextResponse.json({ saved: false, reason: "need-second-vote" });
  }

  // NX: giữ bản lưu đầu tiên, không ai ghi đè được bản dịch đã có.
  const saved = await setMany(
    [{ key, value: JSON.stringify(page) }],
    page.overlays.length > 0 ? TTL_SECONDS : EMPTY_TTL_SECONDS,
    true,
  );
  return NextResponse.json({ saved });
}
