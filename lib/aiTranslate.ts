// Đợt 7C (tùy chọn): dịch cả trang bằng Gemini (gói miễn phí của Google AI Studio) để có ngữ cảnh tốt hơn Google Dịch:
// đại từ xưng hô nhất quán, câu bị chia sang nhiều bong bóng, giữ tên riêng.
// Chỉ bật khi có biến môi trường GEMINI_API_KEY. Hết lượt trong ngày, lỗi, hoặc trả sai số dòng → trả null,
// nơi gọi dùng Google như cũ và không lưu bản dịch dự phòng vào cache khi AI đang bật.
//
// Hạn mức gói miễn phí (tra 12/12/2026, số từ các bài viết, Google không công bố cố định): Flash-Lite khoảng 15 lượt/phút,
// 500 lượt/ngày. Mặc định dùng tối đa AI_DAILY_LIMIT = 400 lượt/ngày và 12 lượt/phút để chừa chỗ.
import { runPipeline } from "@/lib/sharedStore";
import type { GroupTranslationHints, GroupTranslator } from "@/lib/contextTranslate";

const API = "https://generativelanguage.googleapis.com/v1beta/models";
const TIMEOUT_MS = 20_000;
const PER_MINUTE = 12;
const LANGUAGE_NAMES: Record<string, string> = { vi: "Vietnamese", en: "English", ja: "Japanese", ko: "Korean", "zh-CN": "Simplified Chinese" };

const apiKey = () => process.env.GEMINI_API_KEY || "";
const model = () => process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
const dailyLimit = () => Math.max(0, Number.parseInt(process.env.AI_DAILY_LIMIT || "400", 10) || 0);

export const isAiTranslateEnabled = () => Boolean(apiKey()) && dailyLimit() > 0;

// Ngày theo giờ Thái Bình Dương (Google đặt lại hạn mức lúc 0 giờ PT).
const dayKey = () => `ai:v1:${new Date(Date.now() - 8 * 3600_000).toISOString().slice(0, 10)}`;

let minuteWindow = 0;
let minuteCount = 0;
let localDay = "";
let localCount = 0;
let pausedUntil = 0;

// Giữ một lượt: kiểm tra giới hạn phút (trong máy chủ này) và giới hạn ngày (Redis chung; không có Redis thì đếm tại chỗ).
async function takeQuota() {
  const now = Date.now();
  if (now < pausedUntil) return false;
  if (now - minuteWindow > 60_000) { minuteWindow = now; minuteCount = 0; }
  if (minuteCount >= PER_MINUTE) return false;
  const key = dayKey();
  const items = await runPipeline([["INCR", key], ["EXPIRE", key, 2 * 86400]]);
  const used = typeof items?.[0]?.result === "number" ? (items[0].result as number) : null;
  if (used === null) {
    if (localDay !== key) { localDay = key; localCount = 0; }
    localCount += 1;
    if (localCount > dailyLimit()) return false;
  } else if (used > dailyLimit()) {
    return false;
  }
  minuteCount += 1;
  return true;
}

const buildPrompt = (lines: string[], source: string, target: string, hints?: GroupTranslationHints) => [
  `Translate these speech-bubble lines from one manga/manhwa page into natural, casual ${LANGUAGE_NAMES[target] ?? target}.`,
  `Source language: ${source === "auto" ? "detect it" : LANGUAGE_NAMES[source] ?? source}. The lines come from one page and may cover different speakers and scenes.`,
  "Rules:",
  "- Return a JSON array of strings with exactly the same number of items, in the same order. One item per input line; never merge or split lines.",
  "- A sentence may continue across lines: translate each line as its own part so the parts read naturally together.",
  "- For Vietnamese, choose self-reference and address for each speaker and listener. Use the roles supplied for that bubble. Else infer only from evidence such as a name in direct address, kinship or status. Reassess when the speaker changes. With insufficient evidence use neutral phrasing or omit an implicit pronoun if natural.",
  "- Treat narration, inner thoughts and quoted speech separately. Do not carry a form of address across unrelated bubbles. Repair OCR word breaks when the intended word is clear.",
  "- Keep character and place names as written (do not translate or transliterate them). Keep text inside quotes as a title if it is one.",
  "- Keep sound effects short. Do not add notes, romanization or explanations.",
  hints?.names.length ? `Known names in this series: ${hints.names.slice(0, 60).join(", ")}.` : "",
  ...(hints?.dialogue ?? []),
  ...(hints?.roles.flatMap((role, index) => role ? [
    `Bubble ${index + 1}: ${role.speaker} speaks to ${role.listener}. Use “${role.self}” for self and “${role.address}” for the listener when a pronoun is needed.`,
  ] : []) ?? []),
  "Lines:",
  JSON.stringify(lines),
].filter(Boolean).join("\n");

export const geminiGroupTranslator: GroupTranslator = async (lines, source, target, hints) => {
  if (!isAiTranslateEnabled() || lines.length === 0) return null;
  if (!(await takeQuota())) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${API}/${encodeURIComponent(model())}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey() },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: buildPrompt(lines, source, target, hints) }] }],
        generationConfig: {
          temperature: 0.3,
          responseMimeType: "application/json",
          responseSchema: { type: "ARRAY", items: { type: "STRING" } },
        },
      }),
      signal: controller.signal,
      cache: "no-store",
    });
    if (response.status === 429) {
      pausedUntil = Date.now() + 60_000; // hết lượt phút/ngày phía Google: nghỉ 1 phút
      return null;
    }
    if (!response.ok) throw new Error(`Gemini HTTP ${response.status}`);
    const data = (await response.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
    const text = data.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("") ?? "";
    const parsed = JSON.parse(text) as unknown;
    if (!Array.isArray(parsed) || parsed.length !== lines.length || !parsed.every((item) => typeof item === "string" && item.trim())) {
      console.warn("[ai-translate] Gemini trả sai số dòng, dùng Google:", { expected: lines.length, got: Array.isArray(parsed) ? parsed.length : typeof parsed });
      return null;
    }
    return { texts: (parsed as string[]).map((item) => item.trim()), provider: "gemini-context" };
  } catch (error) {
    console.warn("[ai-translate] Gemini lỗi, dùng Google:", error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
};
