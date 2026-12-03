import { NextRequest, NextResponse } from "next/server";
import { googleTranslate, translateGoogleWeb } from "@/lib/googleTranslate";
import { getDictionaryContext, verifyVietnameseTerms } from "@/lib/dictionary";

export const runtime = "nodejs";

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

const translateChunk = async (
  text: string,
  source: string,
  target: string,
  imageTranslation = false,
) => {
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
      : imageTranslation
        ? await translateGoogleWeb(text, source, target).catch(async () => ({
            text: await googleTranslate(text, source, target),
            provider: "google-translate-api-x" as const,
          }))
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

export async function POST(request: NextRequest) {
  try {
    const sessionId = request.headers.get("x-readora-session-id") || "unknown-session";
    const requestJobId = request.headers.get("x-readora-job-id") || "unknown-job";
    const { text, source = "auto", target = "vi", imageTranslation = false, jobId } = await request.json();
    const jobIdForLog = typeof jobId === "string" && jobId ? jobId : requestJobId;
    console.info("[translate-text] request", { sessionId, jobId: jobIdForLog });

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
    if (!["google-translate-api-x", "google-translate-web", "dictionary-minhqnd"].includes(firstResult.provider)) {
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
            if (!["google-translate-api-x", "google-translate-web", "dictionary-minhqnd"].includes(result.provider)) {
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
