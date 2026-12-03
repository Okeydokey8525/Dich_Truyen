import { pipeline } from "@huggingface/transformers";

const MODEL_ID = "DanVP/MoxhiMT-30-web";
// Marian Hachimi có giới hạn 512 token cho cả encoder/decoder. Tiếng Trung
// có thể gần như mỗi ký tự là một token, nên phải chừa chỗ cho token đặc biệt.
const MAX_INPUT_CHARS = 260;

type TranslationPipeline = (text: string, options?: Record<string, unknown>) => Promise<
  Array<{ translation_text?: string; generated_text?: string } | string>
>;

let translatorPromise: Promise<TranslationPipeline> | null = null;

const getTranslator = () => {
  if (!translatorPromise) {
    translatorPromise = pipeline("translation", MODEL_ID, {
      // Bản fp16 WebGPU và q8 decoder hiện gây lỗi/lặp token với Marian này
      // trong Transformers.js. Dùng ONNX fp32/WASM để ưu tiên chất lượng ổn định.
      device: "wasm",
      dtype: "fp32",
    } as never) as unknown as Promise<TranslationPipeline>;
    translatorPromise.catch(() => {
      translatorPromise = null;
    });
  }
  return translatorPromise;
};

export async function translateWithHachimi(
  text: string,
  onChunk?: (translatedText: string, index: number, total: number, sourceText: string) => void,
) {
  const translator = await getTranslator();
  const chunks: string[] = [];

  // Tách riêng phần chữ và phần xuống dòng. Không trim/gom paragraph ở đây,
  // vì như vậy sẽ làm mất bố cục văn bản gốc khi dịch Hachimi.
  for (const part of text.split(/(\n+)/)) {
    if (!part) continue;
    if (/^\n+$/.test(part)) {
      continue;
    }
    for (let index = 0; index < part.length; index += MAX_INPUT_CHARS) {
      chunks.push(part.slice(index, index + MAX_INPUT_CHARS));
    }
  }

  const translatedChunks: string[] = [];
  for (let index = 0; index < chunks.length; index += 1) {
    const maxNewTokens = Math.max(256, Math.min(480, Math.ceil(chunks[index].length * 1.6)));
    const output = await translator(chunks[index], {
      max_new_tokens: maxNewTokens,
      min_new_tokens: 1,
      num_beams: 1,
      no_repeat_ngram_size: 3,
      repetition_penalty: 1.1,
    });
    const firstOutput = output[0];
    const translated = (typeof firstOutput === "string"
      ? firstOutput
      : firstOutput?.translation_text || firstOutput?.generated_text || "").trim();
    if (!translated) throw new Error("HachimiMT không trả về bản dịch");
    const repeatedRun = translated.match(/(.{2,24})\1{5,}/u);
    if (repeatedRun || translated.length > Math.max(1200, chunks[index].length * 5)) {
      throw new Error("HachimiMT tạo kết quả lặp bất thường");
    }
    translatedChunks.push(translated);
    onChunk?.(translated, index, chunks.length, chunks[index]);
  }
  let translatedIndex = 0;
  let result = "";
  for (const part of text.split(/(\n+)/)) {
    if (!part) continue;
    if (/^\n+$/.test(part)) {
      result += part;
    } else {
      const partChunkCount = Math.max(1, Math.ceil(part.length / MAX_INPUT_CHARS));
      result += translatedChunks.slice(translatedIndex, translatedIndex + partChunkCount).join("");
      translatedIndex += partChunkCount;
    }
  }
  return result;
}
