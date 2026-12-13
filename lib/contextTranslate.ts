// Đợt 7A–7B: dịch cả trang một lần có ngữ cảnh + giữ tên riêng theo từng bộ truyện.
//
// 7A. Các câu của một trang (theo thứ tự đọc) được gửi Google trong MỘT đoạn dạng hội thoại "- câu" mỗi dòng,
//     rồi tách lại theo dòng. Đo trên 56 trang thật (Omniscient Reader 259, 262): tách đúng 44/44 trang nhiều câu,
//     số lần gọi Google 265 → 44, ~1,4 s/trang thay vì ~4,3 s. Câu bị chia sang hai bong bóng dịch liền mạch hơn.
//     Chữ IN HOA (bản dịch tiếng Anh của scanlation gần như luôn in hoa) đổi thành chữ thường kiểu câu trước khi dịch:
//     Google dịch chữ in hoa rất tệ ("ĐÃ ĐÃ ĐƯỢC MỘT LẦN NÀY" → "Đã lâu không gặp rồi").
//     Dòng lệch số lượng thì dịch lại từng câu. Kết quả cả trang lưu vào bộ nhớ trang (không ghi vào bộ nhớ
//     từng câu tm:v1, vì bản dịch có ngữ cảnh của một câu phụ thuộc các câu xung quanh).
// 7B. Sau khi đổi chữ thường, tên riêng bị viết thường ("yoo joonghyuk"). Từ tiếng Anh nào Google để nguyên trong bản
//     dịch tiếng Việt thì coi là tên riêng: viết hoa lại, và nhớ theo bộ truyện (Redis nm:v1:<mã truyện>, 180 ngày)
//     để trang/chương sau giữ tên ở dạng viết hoa ngay từ câu gốc (Google giữ tên viết hoa ổn định hơn).
import { createHash } from "node:crypto";
import { googleTranslate, normalizeLanguage } from "@/lib/googleTranslate";
import { getMany, runPipeline, setMany } from "@/lib/sharedStore";
import { applyDialogueAddress, normalizeDialogueQuotes, punctuateVocative, restoreVocative, seriesDialogueHints, seriesDialogueNames, seriesDialogueVersion, splitVocative, type DialogueRole } from "@/lib/seriesDialogue";

const PAGE_TTL_SECONDS = 180 * 24 * 60 * 60;
const NAME_TTL_SECONDS = 180 * 24 * 60 * 60;
const MAX_GROUP_CHARS = 3500;
const MAX_SERIES_NAMES = 300;
const PAGE_KEY_VERSION = "tp:v3";
const NAME_KEY_VERSION = "nm:v1";

export type ContextResult = { texts: string[]; provider: string; names: string[]; cacheable: boolean };

const clean = (text: string) => text.replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim();

// Chữ IN HOA: có ít nhất 2 chữ cái và không có chữ thường nào.
export const isShouting = (text: string) => {
  const letters = text.replace(/[^\p{L}]/gu, "");
  return letters.length >= 2 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
};

const titleCase = (word: string) => word.replace(/(^|[-'’])(\p{Ll})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase());

// Chữ thường kiểu câu: viết hoa đầu câu, "I", và tên riêng đã biết của bộ truyện.
export const sentenceCase = (text: string, names: Set<string>) => {
  let value = text.toLowerCase()
    .replace(/(^|[.!?…]\s+|^[\s"'“‘「『(<[\]…~*-]+)(\p{Ll})/gu, (_, before: string, ch: string) => before + ch.toUpperCase())
    .replace(/\bi\b/g, "I")
    .replace(/\bi(['’](?:m|ve|ll|d))\b/g, "I$1");
  if (names.size > 0) {
    value = value.replace(/\p{L}[\p{L}'’-]*/gu, (word) => (names.has(word.toLowerCase().replace(/['’-]+$/u, "")) ? titleCase(word) : word));
  }
  return value;
};

// Từ tiếng Anh hay bị Google để nguyên mà KHÔNG phải tên riêng; và âm tiết tiếng Việt không dấu trùng chữ tiếng Anh.
const NOT_NAMES = new Set(`
okay ok hey huh hmm umm ugh wow oh ah eh yeah yes no nope sir madam mister miss mr mrs ms lol hah haha hehe
the and but you she him her his they them their what who why how when where this that with from for are was were
not can cant will would could should have has had been just like well yes really sorry thanks thank please
con tin ban man ton tan van long hoa may lo hang bang ham han nghe chi anh em ong ba sao nam hay mai lan hung
dung minh thu thanh tam nga trang linh hai dong ninh son phong quang vinh
`.split(/\s+/).filter(Boolean));

const wordsOf = (text: string) => (text.match(/\p{L}[\p{L}'’-]*/gu) ?? []).map((word) => word.replace(/['’-]+$/u, ""));

// Tìm tên riêng trong một dòng: từ (≥3 chữ cái Latin) có trong câu gốc và còn nguyên trong bản dịch tiếng Việt.
const findKeptNames = (source: string, translated: string) => {
  const out = new Set(wordsOf(translated).map((word) => word.toLowerCase()));
  const found: string[] = [];
  for (const word of wordsOf(source)) {
    const lower = word.toLowerCase();
    if (lower.length < 3 || !/^[a-z'’-]+$/.test(lower) || NOT_NAMES.has(lower)) continue;
    if (out.has(lower) && !found.includes(lower)) found.push(lower);
  }
  return found;
};

// Chỉ viết hoa từ mà chính câu gốc của bong bóng đó cũng có (tên "Tim" không làm "tim" = trái tim bị viết hoa ở câu khác).
const restoreNames = (translated: string, sourceLine: string, names: Set<string>) => {
  const inSource = new Set(wordsOf(sourceLine).map((word) => word.toLowerCase()).filter((word) => names.has(word)));
  return inSource.size === 0
    ? translated
    : translated.replace(/\p{L}[\p{L}'’-]*/gu, (word) => (inSource.has(word.toLowerCase().replace(/['’-]+$/u, "")) ? titleCase(word) : word));
};

const seriesKey = (series: string) => `${NAME_KEY_VERSION}:${series}`;

async function loadSeriesNames(series?: string) {
  if (!series) return new Set<string>();
  const items = await runPipeline([["SMEMBERS", seriesKey(series)]]);
  const members = items?.[0]?.result;
  return new Set(Array.isArray(members) ? members.filter((item): item is string => typeof item === "string") : []);
}

async function rememberSeriesNames(series: string | undefined, names: string[], known: Set<string>) {
  const fresh = names.filter((name) => !known.has(name));
  if (!series || fresh.length === 0 || known.size >= MAX_SERIES_NAMES) return;
  await runPipeline([
    ["SADD", seriesKey(series), ...fresh.slice(0, MAX_SERIES_NAMES - known.size)],
    ["EXPIRE", seriesKey(series), NAME_TTL_SECONDS],
  ]);
}

const pageKey = (lines: string[], source: string, target: string, series: string | undefined, preferAi: boolean, roles: Array<DialogueRole | undefined>) =>
  `${PAGE_KEY_VERSION}:${source}:${target}:${createHash("sha1")
    .update(JSON.stringify([series ?? "", seriesDialogueVersion(series), preferAi, lines, roles])).digest("hex")}`;

// Gom các dòng liên tiếp thành nhóm ≤ MAX_GROUP_CHARS (Google nhận tối đa ~5000 ký tự một lần).
const groupLines = (lines: string[]) => {
  const groups: number[][] = [];
  let current: number[] = [];
  let size = 0;
  lines.forEach((line, index) => {
    if (current.length > 0 && size + line.length + 3 > MAX_GROUP_CHARS) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(index);
    size += line.length + 3;
  });
  if (current.length > 0) groups.push(current);
  return groups;
};

const splitDialogue = (text: string) =>
  text.split("\n").map((line) => line.replace(/^\s*[-–—]\s*/, "").trim()).filter(Boolean);

// Bộ dịch có ngữ cảnh: mặc định Google. Đợt 7C có thể gắn AI (xem lib/aiTranslate.ts) qua tham số translateGroup.
export type GroupTranslationHints = { names: string[]; glossaryNames: string[]; dialogue: string[]; roles: Array<DialogueRole | undefined> };
export type GroupTranslator = (lines: string[], source: string, target: string, hints?: GroupTranslationHints) => Promise<{ texts: string[]; provider: string } | null>;

export const googleGroupTranslator: GroupTranslator = async (lines, source, target, hints) => {
  const spoken = lines.map((line, index) => splitVocative(line, hints?.roles[index], hints?.glossaryNames));
  const translated = await googleTranslate(spoken.map(({ clause }) => `- ${clause}`).join("\n"), source, target);
  const parts = splitDialogue(translated);
  return parts.length === lines.length
    ? { texts: parts.map((text, index) => restoreVocative(text, spoken[index])), provider: "google-context" }
    : null;
};

export async function translatePageWithContext(
  texts: string[],
  sourceLanguage: string,
  targetLanguage: string,
  options: { series?: string; translators?: GroupTranslator[]; roles?: Array<DialogueRole | undefined> } = {},
): Promise<ContextResult> {
  const source = normalizeLanguage(sourceLanguage);
  const target = normalizeLanguage(targetLanguage);
  const glossaryNames = seriesDialogueNames(options.series);
  const ambiguousNames = new Set(glossaryNames.map((name) => name.toLowerCase()));
  const known = await loadSeriesNames(options.series);
  for (const name of ambiguousNames) known.delete(name);
  const roles = texts.map((_, index) => target === "vi" ? options.roles?.[index] : undefined);
  const prepared = texts.map((text, index) => {
    const value = clean(text);
    const line = isShouting(value) ? sentenceCase(value, known) : value;
    return punctuateVocative(line, roles[index]);
  });

  const translators = options.translators?.length ? options.translators : [googleGroupTranslator];
  const preferAi = translators[0] !== googleGroupTranslator;
  const key = pageKey(prepared, source, target, options.series, preferAi, roles);
  const cached = (await getMany([key]))?.[0];
  if (cached) {
    try {
      const parsed = JSON.parse(cached) as { t?: unknown; p?: unknown };
      if (Array.isArray(parsed.t) && parsed.t.length === texts.length && parsed.t.every((item) => typeof item === "string" && item.trim())) {
        return { texts: parsed.t as string[], provider: `page-memory:${String(parsed.p ?? "")}`, names: [], cacheable: true };
      }
    } catch {
      // Bản ghi hỏng: dịch lại.
    }
  }

  const results: string[] = new Array(texts.length).fill("");
  const providers = new Set<string>();
  let cacheable = true;
  for (const group of groupLines(prepared)) {
    const lines = group.map((index) => prepared[index]);
    let done: { texts: string[]; provider: string } | null = null;
    if (lines.length > 1 || preferAi) {
      for (const translator of translators) {
        const candidate = await translator(lines, sourceLanguage, targetLanguage, {
          names: [...new Set([...glossaryNames, ...known])], glossaryNames, dialogue: seriesDialogueHints(lines, options.series, target),
          roles: group.map((index) => roles[index]),
        }).catch((error) => {
          console.warn("[context-translate] dịch gộp lỗi, thử cách khác:", error instanceof Error ? error.message : error);
          return null;
        });
        if (candidate?.texts.length === lines.length &&
            candidate.texts.every((text) => typeof text === "string" && text.trim())) {
          done = candidate;
          break;
        }
        if (translator === translators[0] && preferAi) cacheable = false;
      }
    }
    if (!done) {
      // Một câu, hoặc gộp bị lệch dòng: dịch từng câu (vẫn dùng câu đã đổi chữ thường).
      const single = await Promise.all(lines.map(async (line, position) => {
        const spoken = splitVocative(line, roles[group[position]], glossaryNames);
        const text = await googleTranslate(spoken.clause, sourceLanguage, targetLanguage);
        return restoreVocative(text.trim(), spoken);
      }));
      done = { texts: single, provider: lines.length > 1 ? "google-line-fallback" : "google-single" };
    }
    providers.add(done.provider);
    group.forEach((index, position) => { results[index] = done.texts[position]; });
  }

  // 7B: tên riêng Google để nguyên → viết hoa lại; lưu cho bộ truyện. Chỉ áp cho câu gốc chữ Latin in hoa.
  const learned = new Set<string>();
  prepared.forEach((line, index) => {
    if (!isShouting(clean(texts[index]))) return;
    findKeptNames(line, results[index]).forEach((name) => {
      if (!ambiguousNames.has(name)) learned.add(name);
    });
  });
  const allNames = new Set([...known, ...learned]);
  const finalTexts = results.map((text, index) => {
    const restored = isShouting(clean(texts[index])) ? restoreNames(text, prepared[index], allNames) : text;
    return target === "vi" ? normalizeDialogueQuotes(applyDialogueAddress(restored, prepared[index], roles[index])) : restored;
  });

  const provider = [...providers].join("+");
  if (cacheable && finalTexts.every((text) => text)) {
    await setMany([{ key, value: JSON.stringify({ t: finalTexts, p: provider }) }], PAGE_TTL_SECONDS);
  }
  await rememberSeriesNames(options.series, [...learned], known);
  return { texts: finalTexts, provider, names: [...learned], cacheable };
}
