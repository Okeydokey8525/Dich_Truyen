import { translate } from "google-translate-api-x";
import { translateViaGoogleWeb } from "@/lib/googleTranslateWeb";
import { findTranslation, rememberTranslation } from "@/lib/translationMemory";

const TRANSLATION_TIMEOUT_MS = 10000;
const RATE_LIMIT_COOLDOWN_MS = 60_000;
let rateLimitedUntil = 0;
const LANGUAGE_ALIASES: Record<string, string> = {
  eng: "en", jpn: "ja", kor: "ko", chi_sim: "zh-CN", "zh-CN": "zh-CN",
  zh: "zh-CN", spa: "es", fra: "fr", deu: "de", ita: "it", por: "pt",
  rus: "ru", manga_vert: "ja",
};

export const normalizeLanguage = (language: string) => LANGUAGE_ALIASES[language] ?? language;

export async function googleTranslate(text: string, from = "auto", to = "vi") {
  const value = text.trim();
  const resolvedFrom = normalizeLanguage(from);
  const resolvedTo = normalizeLanguage(to);
  if (!value || resolvedFrom === resolvedTo) return text;
  if (Date.now() < rateLimitedUntil) {
    const error = new Error("Google Translate is temporarily rate limited");
    Object.assign(error, { status: 429, statusCode: 429 });
    throw error;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TRANSLATION_TIMEOUT_MS);
  try {
    try {
      const result = await translate(value, {
        from: resolvedFrom,
        to: resolvedTo,
        forceBatch: false,
        requestOptions: { signal: controller.signal },
      });
      return result.text.trim() || text;
    } catch (error) {
      const status = (error as { status?: number; statusCode?: number }).status ??
        (error as { statusCode?: number }).statusCode;
      if (status === 429) rateLimitedUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
      throw error;
    }
  } finally {
    clearTimeout(timeout);
  }
}

export async function translateGoogleWeb(text: string, from = "auto", to = "vi") {
  const source = normalizeLanguage(from);
  const target = normalizeLanguage(to);
  const translatedText = (await translateViaGoogleWeb(text, source, target)).trim();
  if (!translatedText || translatedText.normalize("NFKC") === text.trim().normalize("NFKC")) {
    throw new Error("Google Translate trả về bản dịch rỗng hoặc nguyên văn");
  }
  await rememberTranslation({ text, translatedText, source, target, provider: "google-translate-web" });
  return { text: translatedText, provider: "google-translate-web" as const };
}

export async function translateWithFallback(text: string, from = "auto", to = "vi") {
  const source = normalizeLanguage(from);
  const target = normalizeLanguage(to);
  const remembered = await findTranslation(text, source, target);
  if (remembered) return { text: remembered, provider: "google-translate-web" as const };
  return await translateGoogleWeb(text, from, to);
}
