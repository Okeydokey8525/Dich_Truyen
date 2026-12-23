import { NextRequest, NextResponse } from "next/server";
import { googleTranslate, normalizeLanguage, translateGoogleWeb } from "@/lib/googleTranslate";
import { getDictionaryContext, verifyVietnameseTerms, type DictionaryContext } from "@/lib/dictionary";
import { findTranslation, findTranslations, rememberTranslation, rememberTranslations } from "@/lib/translationMemory";
import { googleGroupTranslator, translatePageWithContext } from "@/lib/contextTranslate";
import { geminiGroupTranslator, isAiTranslateEnabled } from "@/lib/aiTranslate";
import {
  applyDialogueAddress, normalizeDialogueQuotes, normalizeSeriesId, resolveDialogueRole,
  restoreVocative, seriesDialogueNames, splitVocative, type DialogueRole,
} from "@/lib/seriesDialogue";
import { pageIdentityFromImageUrl } from "@/lib/pageCacheKey";
import { rateLimit, signTranslation, tooManyRequests } from "@/lib/abuseGuard";

export const runtime = "nodejs";

const EMPTY_DICTIONARY: DictionaryContext = { terms: [], grammar: [] };

// Một request lớn hơn giúp tránh biến một chương dài thành hàng chục request.
// Kết quả vẫn được stream theo từng batch để UI render dần.
const MAX_CHUNK_LENGTH = 1000;
const CHUNK_DELAY_MS = 800;
const splitIntoChunks = (text: string) => {
  const paragraphs = text.split(/\n{2,}/);
  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    const value = paragraph.trim();
    if (!value) continue;

    if (value.length <= MAX_CHUNK_LENGTH) {
      const candidate = current ? `${current}\n\n${value}` : value;
      if (candidate.length <= MAX_CHUNK_LENGTH) {
        current = candidate;
      } else {
        if (current) chunks.push(current);
        current = value;
      }
      continue;
    }

    if (current) {
      chunks.push(current);
      current = "";
    }

    for (let index = 0; index < value.length;) {
      const end = Math.min(index + MAX_CHUNK_LENGTH, value.length);
      const boundary = end < value.length ? value.lastIndexOf(" ", end) : end;
      const splitAt = boundary > index + 80 ? boundary : end;
      chunks.push(value.slice(index, splitAt).trim());
      index = splitAt;
    }
  }

  if (current) chunks.push(current);
  return chunks;
};

// Một từ đơn (không khoảng trắng, không dấu câu) mới có thể khớp nguyên văn một mục từ điển.
const isSingleTerm = (text: string) => /^[\p{L}'’-]{1,30}$/u.test(text.trim());

// Dịch một câu trong ảnh khi bộ nhớ dịch chưa có (không đọc/ghi bộ nhớ ở đây).
// Gọi HTTP (google-translate-api-x) trước: ~0,2–0,5 s và chạy song song được.
// Chrome ẩn (~2,5 s/câu, xếp hàng chung) chỉ dùng khi cách HTTP lỗi hoặc bị Google chặn tạm (429).
// Bỏ tra từ điển cho câu dài vì trang đọc không dùng kết quả đó, chỉ làm chậm thêm.
const translateImageFresh = async (text: string, source: string, target: string) => {
  const exactLookup = target === "vi" && source !== "auto" && isSingleTerm(text)
    ? getDictionaryContext(text, source).then((dictionary) => {
        const entry = dictionary.terms.find((item) =>
          item.source.normalize("NFKC").toLocaleLowerCase() === text.trim().normalize("NFKC").toLocaleLowerCase());
        return entry?.translations[0] || entry?.meanings[0]?.definition;
      }).catch(() => undefined)
    : Promise.resolve(undefined);

  // translateGoogleWeb tự ghi vào bộ nhớ dịch; nhánh api-x do nơi gọi ghi.
  const translated = googleTranslate(text, source, target)
    .then((translatedText) => ({ text: translatedText, provider: "google-translate-api-x" as const }))
    .catch((error) => {
      console.warn("[translate-text] api-x lỗi, chuyển sang Chrome ẩn:", error instanceof Error ? error.message : error);
      return translateGoogleWeb(text, source, target);
    });

  const [dictionaryText, result] = await Promise.all([exactLookup, translated]);
  if (dictionaryText) return { text: dictionaryText, provider: "dictionary-minhqnd" as const };
  return result;
};

const imageFailure = (text: string) => ({
  text,
  provider: "original" as const,
  error: "Google Translate không trả về bản dịch.",
  dictionary: EMPTY_DICTIONARY,
  verifiedVietnameseTerms: 0,
});

// Dịch chữ trong ảnh, từng câu (đường cũ, vẫn dùng khi dịch lại một vùng).
const translateImageChunk = async (text: string, source: string, target: string) => {
  try {
    const remembered = await findTranslation(text, normalizeLanguage(source), normalizeLanguage(target));
    if (remembered) {
      return { text: remembered, provider: "translation-memory" as const, dictionary: EMPTY_DICTIONARY, verifiedVietnameseTerms: 0 };
    }
    const result = await translateImageFresh(text, source, target);
    if (result.provider === "google-translate-api-x") {
      await rememberTranslation({
        text,
        translatedText: result.text,
        source: normalizeLanguage(source),
        target: normalizeLanguage(target),
        provider: result.provider,
      });
    }
    return { ...result, dictionary: EMPTY_DICTIONARY, verifiedVietnameseTerms: 0 };
  } catch (error) {
    console.warn("Image translation unavailable; keeping original chunk", error);
    return imageFailure(text);
  }
};

const MAX_BATCH_TEXTS = 60;
const MAX_BATCH_TEXT_LENGTH = 1000;
const BATCH_CONCURRENCY = 4;

// Dịch cả trang trong một request (đợt 4): tra bộ nhớ cho mọi câu bằng một lệnh,
// dịch các câu còn thiếu song song (tối đa 4 câu cùng lúc), rồi ghi bộ nhớ một lần.
const translateImageBatch = async (texts: string[], source: string, target: string) => {
  const memorySource = normalizeLanguage(source);
  const memoryTarget = normalizeLanguage(target);
  const remembered = await findTranslations(texts, memorySource, memoryTarget);
  const results: Array<{ text: string; provider: string } | { error: string; provider: string }> = texts.map((_, index) =>
    remembered[index]
      ? { text: remembered[index] as string, provider: "translation-memory" }
      : { error: "pending", provider: "original" });

  const missing = texts.map((text, index) => ({ text, index })).filter(({ index }) => !remembered[index]);
  const toRemember: Parameters<typeof rememberTranslations>[0] = [];
  for (let start = 0; start < missing.length; start += BATCH_CONCURRENCY) {
    await Promise.all(missing.slice(start, start + BATCH_CONCURRENCY).map(async ({ text, index }) => {
      try {
        const result = await translateImageFresh(text, source, target);
        results[index] = result;
        if (result.provider === "google-translate-api-x") {
          toRemember.push({ text, translatedText: result.text, source: memorySource, target: memoryTarget, provider: result.provider });
        }
      } catch (error) {
        console.warn("[translate-text] không dịch được câu trong lô:", error instanceof Error ? error.message : error);
        results[index] = { error: "Google Translate không trả về bản dịch.", provider: "original" };
      }
    }));
  }
  await rememberTranslations(toRemember);
  return results;
};

const translateChunk = async (
  text: string,
  source: string,
  target: string,
  imageTranslation = false,
) => {
  if (imageTranslation) return translateImageChunk(text, source, target);
  try {
    // Tra từ trước để có từ loại/nghĩa nền cho việc kiểm tra bản dịch.
    // Không chèn máy móc nghĩa từ điển vào câu vì dễ làm hỏng ngữ cảnh.
    const dictionary = source !== "auto"
      ? await getDictionaryContext(text, source)
      : { terms: [], grammar: [] };
    const exactDictionaryTranslation = target === "vi"
      ? (() => {
        const entry = dictionary.terms.find((item) => item.source.normalize("NFKC").toLocaleLowerCase() === text.trim().normalize("NFKC").toLocaleLowerCase());
        return entry?.translations[0] || entry?.meanings[0]?.definition;
      })()
      : undefined;
    const translated = exactDictionaryTranslation
      ? { text: exactDictionaryTranslation, provider: "dictionary-minhqnd" as const }
      : { text: await googleTranslate(text, source, target), provider: "google-translate-api-x" as const };
    const translatedText = translated.text;
    const verifiedVietnameseTerms = target === "vi"
      ? await verifyVietnameseTerms(translatedText)
      : 0;
    return {
      text: translatedText,
      provider: translated.provider,
      dictionary,
      verifiedVietnameseTerms,
    };
  } catch (error) {
    console.warn("Google translation unavailable; keeping original chunk", error);
    return {
      text,
      provider: "original" as const,
      error: "Google Translate không trả về bản dịch.",
      dictionary: { terms: [], grammar: [] },
      verifiedVietnameseTerms: 0,
    };
  }
};

// Đợt 16: một người đọc thường gửi ≤ 20 yêu cầu/phút (mỗi trang một yêu cầu); 60 là đủ rộng.
const REQUESTS_PER_MINUTE = 60;
// Mỗi IP dùng Gemini tối đa 100 trang/ngày, để một người không tiêu hết hạn mức chung (AI_DAILY_LIMIT).
const AI_PAGES_PER_IP_PER_DAY = 100;

export async function POST(request: NextRequest) {
  const limit = await rateLimit(request, "translate", REQUESTS_PER_MINUTE);
  if (!limit.ok) return tooManyRequests(limit.retryAfter);
  try {
    const sessionId = request.headers.get("x-readora-session-id") || "unknown-session";
    const requestJobId = request.headers.get("x-readora-job-id") || "unknown-job";
    const { text, texts, source = "auto", target = "vi", imageTranslation = false, jobId, context = false, series, image, positions } = await request.json();
    const jobIdForLog = typeof jobId === "string" && jobId ? jobId : requestJobId;
    console.info("[translate-text] request", { sessionId, jobId: jobIdForLog, batch: Array.isArray(texts) ? texts.length : undefined });

    // Dịch cả trang một lần (trang đọc): { texts: [...], imageTranslation: true } → { results: [...] }.
    if (Array.isArray(texts)) {
      const valid = texts.length > 0 && texts.length <= MAX_BATCH_TEXTS && imageTranslation === true &&
        texts.every((item) => typeof item === "string" && item.trim() && item.length <= MAX_BATCH_TEXT_LENGTH);
      if (!valid) {
        return NextResponse.json({ error: "Danh sách câu dịch không hợp lệ" }, { status: 400 });
      }
      const contextualVietnamese = context === true && normalizeLanguage(String(target)) === "vi";
      const seriesId = context === true ? normalizeSeriesId(series) : undefined;
      let roles: Array<DialogueRole | undefined> = [];
      // Đợt 7A–7B: trang đọc gửi context: true (cả trang theo thứ tự đọc) và series = mã truyện.
      const pageId = typeof image === "string" && image.length <= 2000 ? pageIdentityFromImageUrl(image) : null;
      // Đợt 16: chữ ký cho từng câu, gắn với trang này; /api/page-cache chỉ lưu câu có chữ ký.
      const sign = (value: string) => (pageId ? signTranslation(pageId, String(target), value) : undefined);
      if (context === true) {
        if (pageId && Array.isArray(positions) && positions.length === texts.length && contextualVietnamese) {
          roles = positions.map((position) => {
            if (!position || typeof position.x !== "number" || typeof position.y !== "number" ||
                !Number.isFinite(position.x) || !Number.isFinite(position.y)) return;
            return resolveDialogueRole(seriesId, pageId, position);
          });
        }
        try {
          // Đợt 7C: có GEMINI_API_KEY thì thử Gemini trước, hết lượt/lỗi thì Google.
          const aiAllowed = isAiTranslateEnabled() && (await rateLimit(request, "ai", AI_PAGES_PER_IP_PER_DAY, 86400)).ok;
          const translators = aiAllowed ? [geminiGroupTranslator, googleGroupTranslator] : [googleGroupTranslator];
          const page = await translatePageWithContext(texts as string[], String(source), String(target), { series: seriesId, translators, roles });
          console.info("[translate-text] context", { lines: texts.length, provider: page.provider, names: page.names });
          return NextResponse.json(
            { results: page.texts.map((value) => ({ text: value, provider: page.provider, sig: sign(value) })), names: page.names, cacheable: page.cacheable },
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch (error) {
          console.warn("[translate-text] dịch cả trang có ngữ cảnh lỗi, chuyển sang từng câu:", error instanceof Error ? error.message : error);
        }
      }
      const names = seriesDialogueNames(seriesId);
      const spoken = contextualVietnamese ? texts.map((line, index) => splitVocative(line, roles[index], names)) : undefined;
      const results = await translateImageBatch(spoken?.map(({ clause }) => clause) ?? texts as string[], String(source), String(target));
      if (spoken) {
        results.forEach((result, index) => {
          if ("text" in result) {
            const translated = restoreVocative(result.text, spoken[index]);
            result.text = normalizeDialogueQuotes(applyDialogueAddress(translated, texts[index], roles[index]));
          }
        });
      }
      const signedResults = results.map((result) => ("text" in result && typeof result.text === "string" ? { ...result, sig: sign(result.text) } : result));
      return NextResponse.json({ results: signedResults, ...(context === true ? { cacheable: false } : {}) }, { headers: { "Cache-Control": "no-store" } });
    }

    if (typeof text !== "string" || !text.trim()) {
      return NextResponse.json(
        { error: "Văn bản dịch không hợp lệ" },
        { status: 400 },
      );
    }

    const chunks = splitIntoChunks(text);
    const encoder = new TextEncoder();
    const firstResult = await translateChunk(
      chunks[0],
      String(source),
      String(target),
      imageTranslation === true,
    );

    // Không mở stream 200 nếu provider đã thất bại ngay từ request đầu tiên.
    if (!["google-translate-api-x", "google-translate-web", "dictionary-minhqnd", "translation-memory"].includes(firstResult.provider)) {
      return NextResponse.json(
        {
          error: "Google Translate không trả về bản dịch.",
          provider: firstResult.provider,
        },
        { status: 502 },
      );
    }

    // Gửi NDJSON từng chunk để client có thể render ngay khi một đoạn xong.
    const stream = new ReadableStream({
      async start(controller) {
        try {
          for (let index = 0; index < chunks.length; index += 1) {
            const result = index === 0
              ? firstResult
              : await translateChunk(chunks[index], String(source), String(target), imageTranslation === true);
            if (!["google-translate-api-x", "google-translate-web", "dictionary-minhqnd", "translation-memory"].includes(result.provider)) {
              controller.enqueue(
                encoder.encode(
                  JSON.stringify({
                    error: "error" in result
                      ? result.error
                      : "Không dịch được đoạn văn này.",
                    provider: result.provider,
                    sourceText: chunks[index],
                    index,
                    total: chunks.length,
                  }) + "\n",
                ),
              );
              controller.close();
              return;
            }
            controller.enqueue(
              encoder.encode(
                JSON.stringify({
                  ...result,
                  sourceText: chunks[index],
                  index,
                  total: chunks.length,
                }) + "\n",
              ),
            );

            if (index < chunks.length - 1) {
              await new Promise((resolve) => setTimeout(resolve, CHUNK_DELAY_MS));
            }
          }
          controller.close();
        } catch (error) {
          controller.error(error);
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "application/x-ndjson; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    console.error("Text translation error:", error);
    return NextResponse.json(
      { error: "Không thể dịch văn bản lúc này" },
      { status: 502 },
    );
  }
}
