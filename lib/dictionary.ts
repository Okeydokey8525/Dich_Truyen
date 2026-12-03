import "server-only";

const DICTIONARY_URL = "https://dict.minhqnd.com/api/v1/lookup";
const LOOKUP_TIMEOUT_MS = 1800;
const MAX_LOOKUPS_PER_CHUNK = 12;
const cache = new Map<string, DictionaryLookup | null>();

export type DictionaryMeaning = {
  definition?: string;
  definition_lang?: string;
  example?: string;
  pos?: string;
  sub_pos?: string;
};

export type DictionaryLookup = {
  word: string;
  lang: string;
  meanings: DictionaryMeaning[];
  translations: Array<{ translation?: string; lang_code?: string }>;
  relations: Array<{ related_word?: string; relation_type?: string }>;
};

const normalizeLanguage = (language: string) => ({
  auto: "",
  eng: "en",
  jpn: "ja",
  kor: "ko",
  chi_sim: "zh",
  "zh-CN": "zh",
  vi: "vi",
}[language] ?? language);

const fetchLookup = async (word: string, language: string) => {
  const lang = normalizeLanguage(language);
  if (!lang || !word.trim()) return null;
  const key = `${lang}:${word.normalize("NFKC").trim().toLocaleLowerCase()}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
  try {
    const url = new URL(DICTIONARY_URL);
    url.searchParams.set("word", word);
    url.searchParams.set("lang", lang);
    url.searchParams.set("def_lang", "vi");
    const response = await fetch(url, {
      signal: controller.signal,
      cache: "force-cache",
      next: { revalidate: 86400 },
    });
    if (!response.ok) {
      cache.set(key, null);
      return null;
    }
    const data = await response.json() as {
      exists?: boolean;
      word?: string;
      results?: Array<{
        lang_code?: string;
        meanings?: DictionaryMeaning[];
        translations?: Array<{ translation?: string; lang_code?: string }>;
        relations?: Array<{ related_word?: string; relation_type?: string }>;
      }>;
    };
    const result = data.results?.find((item) => item.lang_code === lang) ?? data.results?.[0];
    const lookup = data.exists && result ? {
      word: data.word ?? word,
      lang: result.lang_code ?? lang,
      meanings: result.meanings ?? [],
      translations: result.translations ?? [],
      relations: result.relations ?? [],
    } : null;
    cache.set(key, lookup);
    return lookup;
  } catch {
    cache.set(key, null);
    return null;
  } finally {
    clearTimeout(timeout);
  }
};

const extractTerms = (text: string, language: string) => {
  const cjk = /^(?:ja|ko|zh)/.test(normalizeLanguage(language));
  const terms = cjk
    ? text.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]{2,8}/gu) ?? []
    : text.match(/[\p{L}][\p{L}'’-]{1,30}/gu) ?? [];
  return [...new Set(terms.map((term) => term.trim()).filter(Boolean))]
    .sort((a, b) => b.length - a.length)
    .slice(0, MAX_LOOKUPS_PER_CHUNK);
};

const lookupLanguagesFor = (text: string, language: string) => {
  const normalized = normalizeLanguage(language);
  if (normalized) return [normalized];
  // Với auto, ưu tiên theo hệ chữ để "wonder" được tra bằng EN thay vì bỏ qua.
  if (/[\u3040-\u30ff]/u.test(text)) return ["ja", "zh", "ko"];
  if (/[\uac00-\ud7af]/u.test(text)) return ["ko", "ja", "zh"];
  if (/[\u3400-\u9fff]/u.test(text)) return ["zh", "ja", "ko"];
  return ["en", "vi"];
};

const lookupTerm = async (term: string, languages: string[]) => {
  for (const language of languages) {
    const lookup = await fetchLookup(term, language);
    if (lookup) return lookup;
  }
  return null;
};

export type DictionaryContext = {
  terms: Array<{
    source: string;
    meanings: Array<Pick<DictionaryMeaning, "definition" | "example" | "pos">>;
    translations: string[];
  }>;
  grammar: string[];
};

/**
 * Tra cứu trước khi dịch và dùng lại sau dịch để kiểm tra từ loại/nghĩa.
 * API/dữ liệu minhqnd được ghi công theo CC BY-SA 4.0:
 * https://dict.minhqnd.com/ và https://github.com/minhqnd/dictionary
 */
export async function getDictionaryContext(text: string, sourceLanguage: string): Promise<DictionaryContext> {
  const terms = extractTerms(text, sourceLanguage);
  const languages = lookupLanguagesFor(text, sourceLanguage);
  const lookups = await Promise.all(terms.map((term) => lookupTerm(term, languages)));
  const entries = lookups.flatMap((lookup, index) => lookup ? [{
    source: terms[index],
    meanings: lookup.meanings.slice(0, 2).map(({ definition, example, pos }) => ({ definition, example, pos })),
    translations: lookup.translations
      .filter((item) => item.lang_code === "vi")
      .map((item) => item.translation)
      .filter((value): value is string => Boolean(value))
      .slice(0, 3),
  }] : []);
  return {
    terms: entries,
    grammar: [...new Set(entries.flatMap((entry) => entry.meanings.map((meaning) => meaning.pos).filter((value): value is string => Boolean(value))))].slice(0, 8),
  };
}

export async function verifyVietnameseTerms(text: string) {
  const terms = extractTerms(text, "vi");
  const lookups = await Promise.all(terms.map((term) => fetchLookup(term, "vi")));
  return lookups.reduce((count, lookup) => count + (lookup ? 1 : 0), 0);
}
