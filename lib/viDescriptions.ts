// Đợt 11A: mô tả truyện tiếng Việt cho trang chủ. Máy chủ tự lấy mô tả từ MangaDex (không nhận chữ
// từ trình duyệt, để route không thành máy dịch miễn phí cho người ngoài), dịch bằng Google một lần
// rồi giữ trong Redis 30 ngày. Không có Redis thì vẫn dịch, chỉ không nhớ.
import { createHash } from "crypto";
import { googleTranslate } from "@/lib/googleTranslate";
import { getMany, setMany } from "@/lib/sharedStore";

const TTL_SECONDS = 30 * 24 * 60 * 60;
export const DESCRIPTION_LIMIT = 300;

/** Bỏ phần link/ghi chú cuối mô tả MangaDex và cú pháp markdown, cắt ở ranh giới câu gần 300 ký tự. */
export function cleanDescription(raw: string): string {
  let text = raw.split(/\n\s*(?:---+|___+|\*\*\*+)\s*\n/u)[0];
  text = text.split(/\n\s*\*{0,2}(?:links?|official|raws?|source|note)\*{0,2}\s*:/iu)[0];
  text = text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replace(/https?:\/\/\S+/gu, "")
    .replace(/[*_~`>#]+/gu, "")
    .replace(/\s+/gu, " ")
    .trim();
  if (text.length <= DESCRIPTION_LIMIT) return text;
  const cut = text.slice(0, DESCRIPTION_LIMIT);
  const sentenceEnd = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return sentenceEnd > DESCRIPTION_LIMIT * 0.5 ? cut.slice(0, sentenceEnd + 1) : `${cut.replace(/\s+\S*$/u, "")}…`;
}

const cacheKey = (id: string, text: string) =>
  `md:vi:v1:${id}:${createHash("sha1").update(text).digest("hex").slice(0, 12)}`;

/** Dịch các mô tả (id → mô tả gốc đã làm sạch). Trả id → bản tiếng Việt; lỗi thì bỏ qua truyện đó. */
export async function translateDescriptions(items: Array<{ id: string; text: string }>): Promise<Record<string, string>> {
  const wanted = items.filter((item) => item.text.length > 0);
  const keys = wanted.map((item) => cacheKey(item.id, item.text));
  const cached = (await getMany(keys)) ?? keys.map(() => null);
  const result: Record<string, string> = {};
  const misses: Array<{ id: string; text: string; key: string }> = [];
  wanted.forEach((item, index) => {
    const value = cached[index];
    if (value) result[item.id] = value;
    else misses.push({ ...item, key: keys[index] });
  });
  const fresh: Array<{ key: string; value: string }> = [];
  // 3 yêu cầu song song: đủ nhanh cho 10 truyện mà không dễ bị Google chặn.
  for (let start = 0; start < misses.length; start += 3) {
    await Promise.all(misses.slice(start, start + 3).map(async (item) => {
      try {
        const translated = (await googleTranslate(item.text, "auto", "vi")).trim();
        if (!translated || translated === item.text) return;
        result[item.id] = translated;
        fresh.push({ key: item.key, value: translated });
      } catch (error) {
        console.warn("[mô tả tiếng Việt] dịch lỗi:", item.id, error instanceof Error ? error.message : error);
      }
    }));
  }
  if (fresh.length) await setMany(fresh, TTL_SECONDS);
  return result;
}
