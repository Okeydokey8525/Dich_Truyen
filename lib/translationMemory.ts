import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { getMany, isSharedStoreEnabled, setMany } from "@/lib/sharedStore";

// Bộ nhớ dịch theo câu, hai tầng:
// 1. Kho dùng chung (Upstash Redis, đợt 4): mọi người đọc dùng chung, có trên Vercel.
// 2. File data/translation-memory.json trong repo: bản có sẵn để tra khi kho chưa có câu đó;
//    chỉ được ghi thêm khi chạy ở máy mà không có kho (Vercel không cho ghi file).

type MemoryEntry = {
  source: string;
  target: string;
  text: string;
  translatedText: string;
  provider: string;
  updatedAt: string;
  hits: number;
};

type MemoryFile = Record<string, MemoryEntry>;
type SharedEntry = { t: string; p: string };

export type RememberInput = {
  text: string;
  translatedText: string;
  source: string;
  target: string;
  provider: string;
};

const memoryPath = path.join(process.cwd(), "data", "translation-memory.json");
const SHARED_TTL_SECONDS = 180 * 24 * 60 * 60;
const SHARED_KEY_VERSION = "tm:v1";
let memoryPromise: Promise<MemoryFile> | null = null;
let writeQueue = Promise.resolve();

const normalize = (value: string) =>
  value.normalize("NFKC").replace(/\s+/g, " ").trim();

const makeKey = (text: string, source: string, target: string) =>
  JSON.stringify([source, target, normalize(text)]);

const makeSharedKey = (text: string, source: string, target: string) =>
  `${SHARED_KEY_VERSION}:${source}:${target}:${createHash("sha1").update(normalize(text)).digest("hex")}`;

// Không dùng lại kết quả bị cắt cụt do Google Web chỉ trả về một phần DOM.
// Với đoạn dài, bản dịch quá ngắn gần như chắc chắn là cache lỗi.
const isUsable = (sourceText: string, translatedText: string) => {
  const minimumLength = sourceText.length >= 200
    ? Math.max(40, Math.floor(sourceText.length * 0.25))
    : 1;
  return translatedText.length >= minimumLength && normalize(translatedText) !== normalize(sourceText);
};

// Có kho dùng chung thì file chỉ để đọc; không có kho mà chạy trên Vercel thì cũng không ghi được.
const canWriteFile = () => !isSharedStoreEnabled() && !process.env.VERCEL;

const loadMemory = async (): Promise<MemoryFile> => {
  try {
    return JSON.parse(await readFile(memoryPath, "utf8")) as MemoryFile;
  } catch {
    return {};
  }
};

const getMemory = () => {
  if (!memoryPromise) memoryPromise = loadMemory();
  return memoryPromise;
};

const parseShared = (value: string | null) => {
  if (!value) return null;
  try {
    const entry = JSON.parse(value) as SharedEntry;
    return typeof entry.t === "string" ? entry : null;
  } catch {
    return null;
  }
};

// Tra nhiều câu một lần (một lệnh MGET cho cả trang). Trả mảng cùng thứ tự, câu chưa có là null.
export async function findTranslations(texts: string[], source: string, target: string) {
  const results: Array<string | null> = texts.map(() => null);
  if (texts.length === 0) return results;

  const shared = await getMany(texts.map((text) => makeSharedKey(text, source, target)));
  shared?.forEach((value, index) => {
    const entry = parseShared(value);
    if (entry && isUsable(normalize(texts[index]), entry.t)) results[index] = entry.t;
  });

  if (results.every(Boolean)) return results;
  const memory = await getMemory();
  let touched = false;
  texts.forEach((text, index) => {
    if (results[index]) return;
    const entry = memory[makeKey(text, source, target)];
    if (!entry || !isUsable(entry.text, entry.translatedText)) return;
    results[index] = entry.translatedText;
    if (canWriteFile()) {
      entry.hits += 1;
      entry.updatedAt = new Date().toISOString();
      touched = true;
    }
  });
  if (touched) scheduleWrite(memory);
  return results;
}

export async function findTranslation(text: string, source: string, target: string) {
  return (await findTranslations([text], source, target))[0];
}

// Ghi nhiều câu một lần. Có kho dùng chung thì ghi vào kho (hạn 180 ngày), không thì ghi file.
export async function rememberTranslations(inputs: RememberInput[]) {
  const valid = inputs
    .map((input) => ({ ...input, text: normalize(input.text), translatedText: normalize(input.translatedText) }))
    .filter((input) => input.text && input.translatedText && input.text !== input.translatedText);
  if (valid.length === 0) return;

  if (isSharedStoreEnabled()) {
    await setMany(
      valid.map((input) => ({
        key: makeSharedKey(input.text, input.source, input.target),
        value: JSON.stringify({ t: input.translatedText, p: input.provider } satisfies SharedEntry),
      })),
      SHARED_TTL_SECONDS,
    );
    return;
  }
  if (!canWriteFile()) return;

  const memory = await getMemory();
  for (const input of valid) {
    const key = makeKey(input.text, input.source, input.target);
    memory[key] = {
      source: input.source,
      target: input.target,
      text: input.text,
      translatedText: input.translatedText,
      provider: input.provider,
      updatedAt: new Date().toISOString(),
      hits: memory[key]?.hits ?? 0,
    };
  }

  // Giữ file local không tăng vô hạn. Xóa các mục ít dùng/cũ nhất khi quá lớn.
  const entries = Object.entries(memory);
  if (entries.length > 50000) {
    entries
      .sort(([, a], [, b]) => (a.hits - b.hits) || a.updatedAt.localeCompare(b.updatedAt))
      .slice(0, entries.length - 50000)
      .forEach(([oldKey]) => delete memory[oldKey]);
  }

  scheduleWrite(memory);
}

export async function rememberTranslation(input: RememberInput) {
  await rememberTranslations([input]);
}

function scheduleWrite(memory: MemoryFile) {
  // Lỗi ghi chỉ được báo, không làm hỏng hàng đợi ghi hay làm sập tiến trình (unhandled rejection).
  writeQueue = writeQueue
    .then(async () => {
      await mkdir(path.dirname(memoryPath), { recursive: true });
      await writeFile(memoryPath, JSON.stringify(memory, null, 2), "utf8");
    })
    .catch((error) => {
      console.warn("[translation-memory] không ghi được file:", error instanceof Error ? error.message : error);
    });
}

export async function getTranslationMemoryStats() {
  const memory = await getMemory();
  return {
    entries: Object.keys(memory).length,
    path: memoryPath,
    shared: isSharedStoreEnabled(),
  };
}
