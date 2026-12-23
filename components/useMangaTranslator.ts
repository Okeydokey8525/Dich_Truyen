"use client";

import { computeOverlayStyles, computePatchStyle } from "@/components/overlayLayout";
import { sampleOverlayColors } from "@/components/overlayPaint";
import { eraseTextPatch } from "@/components/textEraser";
import { findBubbleInterior, sharesClosedBubble } from "@/components/bubbleFit";
import { measureSourceText } from "@/components/sourceTextStyle";
import { isLatinTextInNonLatinChapter, isUntranslated } from "@/components/translationFilters";
import { buildNonDialogueContext, classifyNonDialogue, classifyPageArtwork, isBookPromotionLabel, isCreditLabel, isPreservedSkillName, isSeriesTitleText, waitForSeriesTitles, type NonDialogueExplain } from "@/components/sfxFilter";
import { useCallback, useEffect, useRef, useState } from "react";
import { useResolvedTheme } from "@/lib/theme";
import Tesseract from "tesseract.js";
import {
  chooseBestCandidate,
  cleanOCRText,
  createGrayscaleCanvas,
  cropCanvasToBounds,
  detectInkBounds,
  extractCanvasRegion,
  getLanguageFamily,
  getOCRAttempts,
  getOCRScore,
  getRecognitionLanguages,
  getScriptStats,
  isCjkLanguage,
  normalizeTextForTranslation,
  preprocessCanvas,
  preprocessForFullPageManga,
  recognizeWithLayout,
  mergeOCRLines,
  cleanGroupedOCRText,
  sortOCRLinesMangaOrder,
  removeBackgroundFromCanvas,
  reorderVerticalLines,
  deduplicateLensSegments,
  calculateOptimalFontSize,
  resolveOverlayCollisions,
  removeRepeatedPhrases,
} from "@/components/ocrUtils";
import { createReadoraJobId, getReadoraRequestHeaders } from '@/lib/clientRequestIdentity';
import type {
  OCRCandidate,
  OCRLine,
  SelectionRect,
  TranslationOverlay,
  UploadedImage,
} from "@/components/types";
import { translateFromBrowser } from "@/components/clientGoogleTranslate";
import { translateWithChromeBuiltIn } from "@/components/clientChromeTranslator";
import { trackEvent } from "@/lib/analytics";
import { isPageCacheable, loadCachedPage, saveCachedPage } from "@/components/pageCache";
import { normalizeDialogueQuotes, normalizeSeriesId, type DialoguePosition } from "@/lib/seriesDialogue";

export type TextTranslationModel = "google" | "hachimi";
export type TextChunkMapping = { source: string; translated: string };
import { LensCore } from '@rxliuli/chrome-lens-ocr/core';

const MIN_SELECTION_SIZE = 48;

// Mã ngôn ngữ OCR (Tesseract) → mã Google Dịch; mã khác (vd. "he" từ Lens) gửi "auto".
const SOURCE_LANGUAGE_MAP: Record<string, string> = {
  eng: "en",
  jpn: "ja",
  kor: "ko",
  chi_sim: "zh-CN",
  spa: "es",
  fra: "fr",
  deu: "de",
  ita: "it",
  por: "pt",
  rus: "ru",
  vi: "vi",
  manga_vert: "ja",
};

// Dịch tất cả câu của một trang trong một request (đợt 4) thay vì mỗi bóng thoại một request.
// Trả hàm tra bản dịch; câu lỗi/thiếu thì nơi gọi tự dịch lại từng câu như cũ.
const getReaderSeries = () => typeof window === "undefined"
  ? undefined
  : normalizeSeriesId(new URLSearchParams(window.location.search).get("manga"));

const prefetchPageTranslations = async (
  items: Array<{ text: string; source?: string; position: DialoguePosition }>,
  target: string,
  headers: Record<string, string>,
  image: string,
  series?: string,
) => {
  const toServerSource = (source?: string) => (source ? (SOURCE_LANGUAGE_MAP[source] ?? "auto") : "auto");
  // Đợt 7B: mã truyện (tham số manga của trình đọc) để máy chủ nhớ tên riêng theo từng bộ.
  const translated = new Map<number, string>();
  // Đợt 16: câu dịch kèm chữ ký của máy chủ, gửi lại khi lưu cache trang.
  const signed: Array<{ t: string; s: string }> = [];
  let cacheable = true;
  const groups = new Map<string, number[]>();
  for (const [index, { text, source }] of items.entries()) {
    // Đoạn dài/nhiều đoạn được server chia nhỏ ở đường dịch từng câu, giữ nguyên cho đường đó.
    if (text.length > 1000 || /\n{2,}/.test(text)) continue;
    const key = toServerSource(source);
    const list = groups.get(key) ?? [];
    list.push(index);
    groups.set(key, list);
  }
  await Promise.all([...groups].map(async ([source, indices]) => {
    for (let start = 0; start < indices.length; start += 60) {
      const slice = indices.slice(start, start + 60);
      try {
        const response = await fetch("/api/translate-text", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...headers },
          body: JSON.stringify({
            texts: slice.map((index) => items[index].text),
            positions: slice.map((index) => items[index].position),
            source, target, imageTranslation: true, context: true, series, image,
          }),
        });
        if (!response.ok) { cacheable = false; continue; }
        const data = (await response.json()) as { cacheable?: boolean; results?: Array<{ text?: string; error?: string; sig?: string }> };
        if (data.cacheable === false) cacheable = false;
        if (data.results?.length !== slice.length) { cacheable = false; continue; }
        data.results.forEach((result, index) => {
          if (result?.text && !result.error) {
            translated.set(slice[index], result.text.replace(/\s+$/g, ""));
            if (result.sig) signed.push({ t: result.text, s: result.sig });
          }
          else cacheable = false;
        });
      } catch (error) {
        cacheable = false;
        console.warn("[GG Lens translation] dịch cả trang lỗi, chuyển sang dịch từng câu:", error);
      }
    }
  }));
  return { cacheable, signed, lookup: (index: number) => translated.get(index) };
};

// onnxruntime-web và @huggingface/transformers rất nặng: chỉ nạp khi thật sự dùng tới
// (dò ô chữ bằng ONNX, hoặc dịch bằng Hachimi), không nạp sẵn khi mở trang đọc.
const detectComicText: typeof import("@/components/comicTextDetector").detectComicText = async (...args) =>
  (await import("@/components/comicTextDetector")).detectComicText(...args);
const translateWithHachimi: typeof import("@/components/clientHachimiTranslate").translateWithHachimi = async (...args) =>
  (await import("@/components/clientHachimiTranslate")).translateWithHachimi(...args);

const isSameOriginImageUrl = (url: string) =>
  url.startsWith("/") ||
  url.startsWith("data:") ||
  url.startsWith("blob:") ||
  (typeof window !== "undefined" && url.startsWith(window.location.origin));

// Gộp các lượt tải cùng một ảnh đang diễn ra (hiển thị + quét OCR gọi gần như cùng lúc).
// Tải xong thì bỏ khỏi map; lần sau trình duyệt lấy từ HTTP cache.
const inFlightImageLoads = new Map<string, Promise<HTMLImageElement>>();

const loadImageOnce = (url: string) => {
  const pending = inFlightImageLoads.get(url);
  if (pending) return pending;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    const timeout = setTimeout(() => {
      reject(new Error(`Timeout loading image`));
    }, 30000);
    img.onload = () => {
      clearTimeout(timeout);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timeout);
      reject(new Error(`Failed to load image`));
    };
    img.crossOrigin = "anonymous"; // cần để đọc pixel trên canvas khi OCR
    img.src = url;
  }).finally(() => {
    inFlightImageLoads.delete(url);
  });
  inFlightImageLoads.set(url, promise);
  return promise;
};

type ResizeHandle = "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";

type PointerInteraction =
  | {
      mode: "create";
      startX: number;
      startY: number;
    }
  | {
      mode: "move";
      startX: number;
      startY: number;
      initialSelection: SelectionRect;
    }
  | {
      mode: "resize";
      handle: ResizeHandle;
      startX: number;
      startY: number;
      initialSelection: SelectionRect;
    };

type GGScanSegment = {
  text: string;
  sourceLanguage?: string;
  whiteRegionId?: number;
  box: { x: number; y: number; width: number; height: number };
  bubbleDetected?: boolean;
  bubblePoints?: Array<{ x: number; y: number }>;
  textBox?: { x: number; y: number; width: number; height: number };
  textBoxes?: Array<{ x: number; y: number; width: number; height: number }>;
  source_indices: number[];
  /** Đợt 10F: vị trí trong textBoxes / text nơi một khối chữ mới bắt đầu (nối nhờ cùng vùng trắng). */
  blockStarts?: Array<{ box: number; char: number }>;
};

type Rect = { x: number; y: number; width: number; height: number };
const unionRect = (boxes: Rect[]): Rect => {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
};

/**
 * Đợt 10F: khung kể chuyện bậc thang (hai khung chữ nhật chồng nhau, mỗi khung một khối chữ lệch cột).
 * 10D gộp hai khối vì cùng một vùng trắng; ở đây tách lại thành các phần nếu hai khối liền nhau đều có
 * ≥ 2 dòng và tâm lệch nhau > 15 % bề rộng khối rộng hơn (bong bóng thường: các dòng thẳng một cột).
 */
function splitSteppedBlocks(segment: GGScanSegment): Array<{ boxes: Rect[]; sourceChars: number }> | null {
  const boxes = segment.textBoxes;
  const starts = segment.blockStarts;
  if (!boxes?.length || !starts?.length) return null;
  const cuts = [{ box: 0, char: 0 }, ...starts, { box: boxes.length, char: segment.text.length }];
  let blocks = cuts.slice(0, -1).map((cut, i) => ({
    boxes: boxes.slice(cut.box, cuts[i + 1].box),
    sourceChars: Math.max(1, cuts[i + 1].char - cut.char),
  })).filter((block) => block.boxes.length > 0);
  const stepped = (a: Rect[], b: Rect[]) => {
    if (a.length < 2 || b.length < 2) return false;
    const ra = unionRect(a);
    const rb = unionRect(b);
    const shift = Math.abs(ra.x + ra.width / 2 - (rb.x + rb.width / 2));
    return shift > Math.max(ra.width, rb.width) * 0.15;
  };
  // Gộp lại các khối liền nhau không lệch cột.
  const merged: typeof blocks = [];
  for (const block of blocks) {
    const last = merged[merged.length - 1];
    if (last && !stepped(last.boxes, block.boxes)) {
      last.boxes = [...last.boxes, ...block.boxes];
      last.sourceChars += block.sourceChars;
    } else merged.push({ ...block });
  }
  blocks = merged;
  return blocks.length > 1 ? blocks : null;
}

/** Cắt bản dịch thành các phần theo tỉ lệ số chữ gốc, ưu tiên cắt sau dấu câu. */
function splitTranslationByRatio(text: string, weights: number[]): string[] | null {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length < weights.length) return null;
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const ends: number[] = [];
  let length = 0;
  for (const word of words) { length += word.length + 1; ends.push(length); }
  const pieces: string[] = [];
  let from = 0;
  let cumulative = 0;
  for (let part = 0; part < weights.length - 1; part += 1) {
    cumulative += weights[part];
    const target = (cumulative / total) * length;
    let best = -1;
    let bestScore = Infinity;
    // Mỗi phần còn lại cần ít nhất một từ.
    for (let cut = from; cut < words.length - (weights.length - 1 - part); cut += 1) {
      const punctuation = /[.,!?…;:]["”’)]*$/u.test(words[cut]) ? length * 0.12 : 0;
      const score = Math.abs(ends[cut] - target) - punctuation;
      if (score < bestScore) { bestScore = score; best = cut; }
    }
    if (best < from) return null;
    pieces.push(words.slice(from, best + 1).join(' '));
    from = best + 1;
  }
  pieces.push(words.slice(from).join(' '));
  return pieces.every(Boolean) ? pieces : null;
}

export default function useMangaTranslator() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const imageRef = useRef<HTMLImageElement | null>(null);

  const [images, setImages] = useState<UploadedImage[]>([]);

  const [currentIndex, setCurrentIndex] = useState(0);

  const [isDragging, setIsDragging] = useState(false);

  const [ocrText, setOcrText] = useState("");

  const [isProcessing, setIsProcessing] = useState(false);

  const [pendingGGSegments, setPendingGGSegments] = useState<Record<string, GGScanSegment[]>>({});
  const scanCancellationRef = useRef(0);

  // OCR preview settings. The scan is intentionally separate from translation
  // so the raw recognition can be checked in the browser console first.
  const [ocrChunkHeight, setOcrChunkHeight] = useState(800);

  const [selection, setSelection] = useState<SelectionRect>({
    x: 0,
    y: 0,
    width: 0,
    height: 0,
  });

  const [displaySize, setDisplaySize] = useState({
    width: 0,
    height: 0,
  });

  const [imageSize, setImageSize] = useState({
    width: 0,
    height: 0,
  });

  const [isSelecting, setIsSelecting] = useState(false);

  const [sourceLanguage, setSourceLanguage] = useState("auto");

  const [targetLanguage, setTargetLanguage] = useState("vi");

  const [translatorMode, setTranslatorMode] = useState<
    "image" | "text" | "history" | "crop" | "remove-bg" | "donate"
  >("image");

  const [textSourceLanguage, setTextSourceLanguage] = useState("auto");

  const [textTargetLanguage, setTextTargetLanguage] = useState("vi");
  const [textTranslationModel, setTextTranslationModel] = useState<TextTranslationModel>("google");

  const [textInput, setTextInput] = useState("");

  const [textOutput, setTextOutput] = useState("");
  const [textTranslationError, setTextTranslationError] = useState<string | null>(null);
  const [imageToolStatus, setImageToolStatus] = useState("");
  const [removeBackgroundStrength, setRemoveBackgroundStrength] = useState(38);

  const [isTranslatingText, setIsTranslatingText] = useState(false);
  const [textTranslationProgress, setTextTranslationProgress] = useState({ completed: 0, total: 0 });
  const [textChunkMappings, setTextChunkMappings] = useState<TextChunkMapping[]>([]);

  // Đợt 6E: theo nút Sáng/Tối của web (trước đây luôn "dark", setTheme không nơi nào gọi).
  const theme = useResolvedTheme();

  const [hoveredOverlayId, setHoveredOverlayId] = useState<string | null>(null);
  const [activeOverlayId, setActiveOverlayId] = useState<string | null>(null);
  const [draftSelection, setDraftSelection] = useState<SelectionRect | null>(
    null,
  );
  const [draftOcrText, setDraftOcrText] = useState("");
  const [editorSentence, setEditorSentence] = useState("");
  const [editorTranslation, setEditorTranslation] = useState("");
  const [isUpdatingOverlay, setIsUpdatingOverlay] = useState(false);
  const interactionRef = useRef<PointerInteraction | null>(null);
  const generatedImageCountRef = useRef(0);

  // State cho fetch manga từ URL
  const [isFetchingManga, setIsFetchingManga] = useState(false);

  const [overlaysByImage, setOverlaysByImage] = useState<
    Record<string, TranslationOverlay[]>
  >({});

  const currentImage = images[currentIndex];

  // Dọn dữ liệu IndexedDB cũ từ phiên bản thử nghiệm đã lưu ảnh lâu dài.
  // Readora hiện chỉ giữ ảnh trong RAM của tab.
  useEffect(() => {
    if (typeof window !== "undefined" && window.indexedDB) {
      window.indexedDB.deleteDatabase("readora-local-data");
    }
  }, []);

  const currentOverlays = currentImage
    ? (overlaysByImage[currentImage.id] ?? [])
    : [];
  const activeOverlay = activeOverlayId
    ? (currentOverlays.find((overlay) => overlay.id === activeOverlayId) ??
      null)
    : null;
  const activeEditorRegion = activeOverlay ?? draftSelection;

  const updateDisplaySize = () => {
    const canvas = canvasRef.current;

    if (!canvas) return;

    const rect = canvas.getBoundingClientRect();

    setDisplaySize({
      width: rect.width,
      height: rect.height,
    });
  };

  useEffect(() => {
    updateDisplaySize();

    const handleResize = () => {
      updateDisplaySize();
    };

    window.addEventListener("resize", handleResize);

    return () => {
      window.removeEventListener("resize", handleResize);
    };
  }, [currentIndex, images.length]);

  useEffect(() => {
    let timeoutId: number | null = null;

    if (!currentImage) {
      timeoutId = window.setTimeout(() => {
        setActiveOverlayId(null);
        setDraftSelection(null);
        setDraftOcrText("");
        setEditorSentence("");
        setEditorTranslation("");
      }, 0);

      return () => {
        if (timeoutId) {
          window.clearTimeout(timeoutId);
        }
      };
    }

    if (!activeOverlayId) return;

    const overlay = (overlaysByImage[currentImage.id] ?? []).find(
      (item) => item.id === activeOverlayId,
    );

    if (!overlay) {
      // Dịch nền có thể cập nhật danh sách overlay theo từng vùng. Trong
      // khoảng thời gian đó overlay đang được chọn có thể tạm thời chưa nằm
      // trong state; không được đóng trình chỉnh sửa của người dùng.
      if (isProcessing) return;
      timeoutId = window.setTimeout(() => {
        setActiveOverlayId(null);
        setEditorSentence("");
        setEditorTranslation("");
      }, 0);

      return () => {
        if (timeoutId) {
          window.clearTimeout(timeoutId);
        }
      };
    }

    timeoutId = window.setTimeout(() => {
      setEditorSentence(overlay.sentenceText);
      setEditorTranslation(overlay.translatedText);
    }, 0);

    return () => {
      if (timeoutId) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [activeOverlayId, currentImage, overlaysByImage, isProcessing]);

  const drawImage = (url: string) => {
    const paint = (img: HTMLImageElement) => {
      imageRef.current = img;

      const canvas = canvasRef.current;

      if (!canvas) return;

      const ctx = canvas.getContext("2d");

      if (!ctx) return;

      const maxWidth = 1200;
      const scale = Math.min(1, maxWidth / img.width);

      setImageSize({
        width: img.width,
        height: img.height,
      });

      canvas.width = img.width * scale;
      canvas.height = img.height * scale;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      requestAnimationFrame(() => {
        updateDisplaySize();
      });
    };

    // Ảnh cùng origin (qua /api/image-proxy), data: hoặc blob: dùng chung lượt tải với
    // bước quét OCR, tránh tải cùng một trang hai lần. Ảnh ngoài giữ cách cũ (không CORS).
    if (isSameOriginImageUrl(url)) {
      loadImageOnce(url).then(paint).catch((error) => {
        console.warn("Không vẽ được ảnh:", error);
      });
      return;
    }

    const img = new Image();
    img.onload = () => paint(img);
    img.src = url;
  };

  const loadImageElement = (url: string) => loadImageOnce(url);

  const translateText = async (
    text: string,
    target: string,
    source?: string,
    onChunk?: (translatedText: string, index: number, total: number, sourceText?: string) => void,
    model: TextTranslationModel = "google",
    options?: { preferGoogleBrowser?: boolean; googleWebOnly?: boolean; imageTranslation?: boolean },
  ) => {
    const sourceCode = source || "auto";
    const canUseHachimi =
      (sourceCode === "auto" || sourceCode === "zh" || sourceCode === "zh-CN" || sourceCode === "chi_sim") &&
      (target === "vi" || target === "vie");

    const sourceMap = SOURCE_LANGUAGE_MAP;

    const tryHachimiFallback = async () => {
      if (!canUseHachimi) return null;
      try {
        const translated = await translateWithHachimi(text, onChunk);
        return translated;
      } catch (error) {
        console.info("HachimiMT unavailable; keeping server error:", error);
        return null;
      }
    };

    try {
      if (options?.preferGoogleBrowser) {
        try {
          return await translateFromBrowser(
            text,
            sourceMap[sourceCode] ?? "auto",
            target,
            onChunk,
          );
        } catch (browserError) {
          console.warn("Direct Google translation failed; using server fallback", browserError);
          // Continue into /api/translate-text instead of failing the whole region.
        }
      }
      if (model === "hachimi" && canUseHachimi) {
        return await translateWithHachimi(text, onChunk);
      }

      const controller = new AbortController();
      // Nội dung chương dài được dịch theo nhiều đoạn ở server, nên có thể
      // cần lâu hơn 12 giây như trường hợp dịch một đoạn văn ngắn.
      const timeout = window.setTimeout(() => controller.abort(), 180000);
      let response: Response;

      try {
        const jobId = createReadoraJobId();
        response = await fetch("/api/translate-text", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...getReadoraRequestHeaders(jobId),
          },
          body: JSON.stringify({
            text,
            source: source ? (sourceMap[source] ?? "auto") : "auto",
            target,
            imageTranslation: options?.imageTranslation === true,
            jobId,
          }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeout);
      }

      if (!response.ok) {
        let message = `Translation request failed (${response.status})`;
        try {
          const errorData = (await response.json()) as { error?: string };
          if (errorData.error) message = errorData.error;
        } catch {
          // Giữ message mặc định nếu response lỗi không phải JSON.
        }
        if (options?.googleWebOnly) throw new Error(message);
        const hachimiTranslated = await tryHachimiFallback();
        if (hachimiTranslated) return hachimiTranslated;
        try {
          const browserTranslated = await translateFromBrowser(
            text,
            source ? (sourceMap[source] ?? "auto") : "auto",
            target,
            onChunk,
          );
          return browserTranslated.replace(/&#x20;|&#32;|&nbsp;/gi, " ").replace(/\s+$/g, "");
        } catch (browserError) {
          console.info("Browser translation fallback unavailable:", browserError);
        }
        throw new Error(message);
      }

      const contentType = response.headers.get("content-type") || "";
      if (contentType.includes("application/x-ndjson") && response.body) {
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        const translatedChunks: string[] = [];
        const receivedIndexes = new Set<number>();
        let expectedTotal = 0;

        while (true) {
          const { done, value } = await reader.read();
          buffer += decoder.decode(value || new Uint8Array(), { stream: !done });
          const lines = buffer.split("\n");
          buffer = lines.pop() || "";

          for (const line of lines) {
            if (!line.trim()) continue;
            const chunk = JSON.parse(line) as {
              text?: string;
              error?: string;
              index?: number;
              total?: number;
              sourceText?: string;
            };
            if (chunk.error) throw new Error(chunk.error);
            if (typeof chunk.index === "number") receivedIndexes.add(chunk.index);
            if (typeof chunk.total === "number" && chunk.total > expectedTotal) {
              expectedTotal = chunk.total;
            }
            const translatedChunk = (chunk.text || "").replace(/\s+$/g, "");
            const chunkIndex = chunk.index ?? translatedChunks.length;
            translatedChunks[chunkIndex] = translatedChunk;
            onChunk?.(translatedChunk, chunkIndex, chunk.total ?? 0, chunk.sourceText);
          }
          if (done) break;
        }

        if (buffer.trim()) {
          const chunk = JSON.parse(buffer) as { text?: string; error?: string; index?: number; total?: number; sourceText?: string };
          if (chunk.error) throw new Error(chunk.error);
          if (typeof chunk.index === "number") receivedIndexes.add(chunk.index);
          if (typeof chunk.total === "number" && chunk.total > expectedTotal) {
            expectedTotal = chunk.total;
          }
          const translatedChunk = (chunk.text || "").replace(/\s+$/g, "");
          const chunkIndex = chunk.index ?? translatedChunks.length;
          translatedChunks[chunkIndex] = translatedChunk;
          onChunk?.(translatedChunk, chunkIndex, chunk.total ?? 0, chunk.sourceText);
        }
        if (expectedTotal > 0 && receivedIndexes.size !== expectedTotal) {
          throw new Error(`Stream dịch bị thiếu đoạn (${receivedIndexes.size}/${expectedTotal})`);
        }
        return translatedChunks.join("\n\n");
      }

      const data = (await response.json()) as { translatedText?: string };
      return (data.translatedText || text)
        .replace(/&#x20;|&#32;|&nbsp;/gi, " ")
        .replace(/\s+$/g, "");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        console.warn("Translation request timed out");
      } else {
        console.error(error);
      }

      if (options?.googleWebOnly) throw error;
      const hachimiTranslated = await tryHachimiFallback();
      if (hachimiTranslated) return hachimiTranslated;
      try {
        const browserTranslated = await translateFromBrowser(
          text,
          source || "auto",
          target,
          onChunk,
        );
        return browserTranslated.replace(/&#x20;|&#32;|&nbsp;/gi, " ").replace(/\s+$/g, "");
      } catch (browserError) {
        console.info("Browser translation fallback unavailable:", browserError);
      }
      throw error;
    }
  };

  const createImageId = (file: File) =>
    [file.name, file.size, file.lastModified].join("__");

  const createOverlayId = (imageId: string, region: SelectionRect) =>
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : [imageId, region.x, region.y, region.width, region.height].join("_");

  const recognizeOriginalRegion = async (originalRegion: SelectionRect) => {
    const originalImage = imageRef.current;

    if (!originalImage) return null;

    const realX = Math.max(0, Math.round(originalRegion.x));
    const realY = Math.max(0, Math.round(originalRegion.y));
    const realWidth = Math.min(
      originalImage.width - realX,
      Math.round(originalRegion.width),
    );
    const realHeight = Math.min(
      originalImage.height - realY,
      Math.round(originalRegion.height),
    );

    if (realWidth < 20 || realHeight < 20) {
      return null;
    }

    const upscaleFactor =
      isCjkLanguage(sourceLanguage) ||
      sourceLanguage === "manga_vert" ||
      sourceLanguage === "auto"
        ? 3
        : 2;

    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = realWidth * upscaleFactor;
    tempCanvas.height = realHeight * upscaleFactor;

    const tempCtx = tempCanvas.getContext("2d");

    if (!tempCtx) return null;

    tempCtx.imageSmoothingEnabled = true;
    tempCtx.imageSmoothingQuality = "high";

    tempCtx.drawImage(
      originalImage,
      realX,
      realY,
      realWidth,
      realHeight,
      0,
      0,
      tempCanvas.width,
      tempCanvas.height,
    );

    const processedCanvas = preprocessCanvas(tempCanvas);
    const grayscaleCanvas = createGrayscaleCanvas(tempCanvas);
    const inkBounds = detectInkBounds(grayscaleCanvas);
    const focusedRawCanvas = cropCanvasToBounds(tempCanvas, inkBounds);
    const focusedProcessedCanvas = cropCanvasToBounds(
      processedCanvas,
      inkBounds,
    );
    const focusedGrayscaleCanvas = cropCanvasToBounds(
      grayscaleCanvas,
      inkBounds,
    );

    const attempts = getRecognitionLanguages(sourceLanguage).flatMap(
      (language) =>
        getOCRAttempts(language).map((attempt) => ({
          ...attempt,
          label: `${language}:${attempt.label}`,
        })),
    );

    const candidates: OCRCandidate[] = [];

    for (const attempt of attempts) {
      const recognitionLanguage = attempt.label.split(":")[0];
      const recognitionFamily = getLanguageFamily(recognitionLanguage);

      const canvasForRecognition =
        attempt.canvasType === "processed"
          ? focusedProcessedCanvas
          : attempt.canvasType === "grayscale"
            ? focusedGrayscaleCanvas
            : focusedRawCanvas;

      const result = await (
        Tesseract as typeof Tesseract & {
          recognize: (
            image: HTMLCanvasElement,
            langs: string,
            options: Record<string, unknown>,
          ) => Promise<{
            data: {
              lines?: OCRLine[];
              text: string;
              confidence?: number;
            };
          }>;
        }
      ).recognize(canvasForRecognition, recognitionLanguage, {
        logger: () => undefined,
        tessedit_pageseg_mode: attempt.psm,
        preserve_interword_spaces: "1",
      });

      const orderedText = reorderVerticalLines(
        (result.data.lines as OCRLine[]) ?? [],
        recognitionFamily,
      );

      const cleanedText = cleanOCRText(orderedText || result.data.text);

      const textForTranslation = normalizeTextForTranslation(
        cleanedText,
        recognitionFamily,
      );

      const score = getOCRScore(
        textForTranslation,
        result.data.confidence ?? 0,
        recognitionLanguage,
      );
      const { japaneseRatio, koreanRatio, hanRatio } =
        getScriptStats(textForTranslation);

      const scriptRatio =
        recognitionFamily === "jpn"
          ? japaneseRatio
          : recognitionFamily === "kor"
            ? koreanRatio
            : recognitionFamily === "chi_sim"
              ? hanRatio
              : 1;

      candidates.push({
        cleanedText,
        textForTranslation,
        confidence: result.data.confidence ?? 0,
        score,
        label: attempt.label,
        scriptRatio,
        languageFamily: recognitionFamily,
      });
    }

    const bestCandidate = chooseBestCandidate(candidates, sourceLanguage);

    if (!bestCandidate) {
      return null;
    }

    if (
      isCjkLanguage(sourceLanguage) &&
      (bestCandidate.scriptRatio < 0.45 || bestCandidate.confidence < 20)
    ) {
      return null;
    }

    const textForTranslation = bestCandidate.textForTranslation;

    if (!textForTranslation) {
      return null;
    }

    const refinedRegion = inkBounds
      ? {
          x: realX + Math.round(inkBounds.x / upscaleFactor),
          y: realY + Math.round(inkBounds.y / upscaleFactor),
          width: Math.round(inkBounds.width / upscaleFactor),
          height: Math.round(inkBounds.height / upscaleFactor),
        }
      : {
          x: realX,
          y: realY,
          width: realWidth,
          height: realHeight,
        };

    return {
      cleanedText: bestCandidate.cleanedText,
      textForTranslation,
      region: refinedRegion,
    };
  };

  const runOCR = async (selectedArea: SelectionRect) => {
    try {
      if (selectedArea.width < 20 || selectedArea.height < 20) {
        return;
      }

      setIsProcessing(true);

      const originalImage = imageRef.current;
      const canvas = canvasRef.current;

      if (!originalImage || !canvas) return;

      const displayWidth = canvas.getBoundingClientRect().width || canvas.width;

      const displayHeight =
        canvas.getBoundingClientRect().height || canvas.height;

      const scaleX = originalImage.width / displayWidth;
      const scaleY = originalImage.height / displayHeight;

      const recognitionResult = await recognizeOriginalRegion({
        x: Math.max(0, Math.round(selectedArea.x * scaleX)),
        y: Math.max(0, Math.round(selectedArea.y * scaleY)),
        width: Math.round(selectedArea.width * scaleX),
        height: Math.round(selectedArea.height * scaleY),
      });

      if (!recognitionResult) {
        setOcrText("No text detected.");
        return;
      }

      if (currentImage) {
        setDraftSelection({
          x: recognitionResult.region.x,
          y: recognitionResult.region.y,
          width: recognitionResult.region.width,
          height: recognitionResult.region.height,
        });
        setDraftOcrText(recognitionResult.cleanedText);
        setActiveOverlayId(null);
        setEditorSentence(recognitionResult.textForTranslation);
        setEditorTranslation("");
      }

      setOcrText("");
    } catch (error) {
      console.error(error);

      setOcrText("OCR failed.");
    } finally {
      setIsProcessing(false);
    }
  };

  const legacyScanEntireImage = async () => {
    try {
      if (!currentImage || !imageRef.current) return;

      setIsProcessing(true);
      setActiveOverlayId(null);
      setDraftSelection(null);
      setDraftOcrText("");
      setEditorSentence("");
      setEditorTranslation("");

      const originalImage = imageRef.current;
      const tempCanvas = document.createElement("canvas");
      const scale = 1.85;

      tempCanvas.width = Math.max(1, Math.round(originalImage.width * scale));
      tempCanvas.height = Math.max(1, Math.round(originalImage.height * scale));

      const tempCtx = tempCanvas.getContext("2d");

      if (!tempCtx) return;

      tempCtx.imageSmoothingEnabled = false;
      tempCtx.drawImage(
        originalImage,
        0,
        0,
        tempCanvas.width,
        tempCanvas.height,
      );

      const processedCanvas = preprocessForFullPageManga(tempCanvas);
      const fullPageLanguage =
        sourceLanguage === "eng" ? "auto" : sourceLanguage;
      const recognitionLanguages =
        sourceLanguage === "eng"
          ? ["jpn_vert", "jpn", "chi_sim_vert", "chi_sim", "kor"]
          : getRecognitionLanguages(sourceLanguage);
      const attempts = recognitionLanguages.flatMap((language) => [
        {
          label: `${language}:sparse`,
          recognitionLanguage: language,
          psm: Tesseract.PSM.SPARSE_TEXT,
        },
        {
          label: `${language}:auto`,
          recognitionLanguage: language,
          psm: Tesseract.PSM.AUTO,
        },
      ]);

      const scanResults: Array<{
        label: string;
        sentenceText: string;
        lines: OCRLine[];
        blocks: Array<{
          text: string;
          confidence: number;
          bbox: {
            x0: number;
            y0: number;
            x1: number;
            y1: number;
          };
        }>;
        words: Array<{
          text: string;
          confidence: number;
          bbox: {
            x0: number;
            y0: number;
            x1: number;
            y1: number;
          };
        }>;
        recognitionFamily: string;
        confidence: number;
      }> = [];
      const ocrCandidates: OCRCandidate[] = [];

      for (const attempt of attempts) {
        const recognitionLanguage = attempt.recognitionLanguage;
        const recognitionFamily = getLanguageFamily(recognitionLanguage);
        const result = await (
          Tesseract as typeof Tesseract & {
            recognize: (
              image: HTMLCanvasElement,
              langs: string,
              options: Record<string, unknown>,
            ) => Promise<{
              data: {
                lines?: OCRLine[];
                blocks?: Array<{
                  text: string;
                  confidence: number;
                  bbox: {
                    x0: number;
                    y0: number;
                    x1: number;
                    y1: number;
                  };
                }> | null;
                words?: Array<{
                  text: string;
                  confidence: number;
                  bbox: {
                    x0: number;
                    y0: number;
                    x1: number;
                    y1: number;
                  };
                }>;
                text: string;
                confidence?: number;
              };
            }>;
          }
        ).recognize(processedCanvas, recognitionLanguage, {
          logger: () => undefined,
          tessedit_pageseg_mode: attempt.psm,
          preserve_interword_spaces: "1",
        });

        const lines = (result.data.lines as OCRLine[]) ?? [];
        const orderedText = reorderVerticalLines(lines, recognitionFamily);
        const cleanedText = cleanOCRText(orderedText || result.data.text);
        const sentenceText = normalizeTextForTranslation(
          cleanedText,
          recognitionFamily,
        );
        const score = getOCRScore(
          sentenceText,
          result.data.confidence ?? 0,
          recognitionLanguage,
        );
        const { japaneseRatio, koreanRatio, hanRatio } =
          getScriptStats(sentenceText);
        const scriptRatio =
          recognitionFamily === "jpn"
            ? japaneseRatio
            : recognitionFamily === "kor"
              ? koreanRatio
              : recognitionFamily === "chi_sim"
                ? hanRatio
                : 1;

        ocrCandidates.push({
          cleanedText,
          textForTranslation: sentenceText,
          confidence: result.data.confidence ?? 0,
          score,
          label: attempt.label,
          scriptRatio,
          languageFamily: recognitionFamily,
        });

        scanResults.push({
          label: attempt.label,
          sentenceText,
          lines,
          blocks: result.data.blocks ?? [],
          words: result.data.words ?? [],
          recognitionFamily,
          confidence: result.data.confidence ?? 0,
        });
      }

      const bestCandidate = chooseBestCandidate(
        ocrCandidates,
        fullPageLanguage,
      );
      const bestScan = bestCandidate
        ? (scanResults.find((item) => item.label === bestCandidate.label) ??
          null)
        : null;

      if (
        !bestScan ||
        !bestScan.sentenceText.trim() ||
        bestScan.sentenceText.trim().length < 2
      ) {
        setOcrText("Không tìm thấy chữ rõ");
        return;
      }

      const scaleDownFactor = scale * 1.9;

      const toOriginalRegion = (bbox: {
        x0: number;
        y0: number;
        x1: number;
        y1: number;
      }) => {
        const width = Math.max(1, bbox.x1 - bbox.x0);
        const height = Math.max(1, bbox.y1 - bbox.y0);

        return {
          x: Math.max(0, Math.round(bbox.x0 / scaleDownFactor)),
          y: Math.max(0, Math.round(bbox.y0 / scaleDownFactor)),
          width: Math.min(
            originalImage.width,
            Math.round(width / scaleDownFactor),
          ),
          height: Math.min(
            originalImage.height,
            Math.round(height / scaleDownFactor),
          ),
        };
      };

      const blockCandidates = bestScan.blocks
        .map((block) => {
          const rawText = cleanOCRText(block.text ?? "");
          const sentenceText = normalizeTextForTranslation(
            rawText,
            bestScan.recognitionFamily,
          );
          const bbox = block.bbox;

          if (!bbox || !sentenceText) {
            return null;
          }

          const width = Math.max(1, bbox.x1 - bbox.x0);
          const height = Math.max(1, bbox.y1 - bbox.y0);

          if (
            width < processedCanvas.width * 0.012 ||
            height < processedCanvas.height * 0.009 ||
            sentenceText.length < 2
          ) {
            return null;
          }

          return {
            rawText,
            sentenceText,
            region: toOriginalRegion(bbox),
          };
        })
        .filter(
          (
            item,
          ): item is {
            rawText: string;
            sentenceText: string;
            region: SelectionRect;
          } => item !== null,
        );

      const groupedWordCandidates =
        blockCandidates.length > 0
          ? []
          : bestScan.words
              .filter((word) => {
                const text = cleanOCRText(word.text ?? "");
                if (text.length < 2) return false;

                const width = Math.max(1, word.bbox.x1 - word.bbox.x0);
                const height = Math.max(1, word.bbox.y1 - word.bbox.y0);

                return (
                  width >= processedCanvas.width * 0.008 &&
                  height >= processedCanvas.height * 0.007
                );
              })
              .sort((a, b) => {
                const rowDiff = (a.bbox.y0 ?? 0) - (b.bbox.y0 ?? 0);

                if (Math.abs(rowDiff) > 24) {
                  return rowDiff;
                }

                return (a.bbox.x0 ?? 0) - (b.bbox.x0 ?? 0);
              })
              .reduce<
                Array<{
                  rawText: string;
                  sentenceText: string;
                  region: SelectionRect;
                }>
              >((groups, word) => {
                const text = cleanOCRText(word.text ?? "");
                const region = toOriginalRegion(word.bbox);
                const last = groups[groups.length - 1];

                if (!last) {
                  groups.push({
                    rawText: text,
                    sentenceText: text,
                    region,
                  });
                  return groups;
                }

                const lastBottom = last.region.y + last.region.height;
                const verticalGap = Math.abs(region.y - last.region.y);
                const horizontalGap =
                  region.x - (last.region.x + last.region.width);
                const sameRow =
                  verticalGap < Math.max(20, last.region.height * 0.9);

                if (sameRow && horizontalGap > -18 && horizontalGap < 80) {
                  last.rawText = `${last.rawText} ${text}`.trim();
                  last.sentenceText = normalizeTextForTranslation(
                    last.rawText,
                    bestScan.recognitionFamily,
                  );
                  const right = Math.max(
                    last.region.x + last.region.width,
                    region.x + region.width,
                  );
                  const bottom = Math.max(lastBottom, region.y + region.height);
                  last.region = {
                    x: Math.min(last.region.x, region.x),
                    y: Math.min(last.region.y, region.y),
                    width: right - Math.min(last.region.x, region.x),
                    height: bottom - Math.min(last.region.y, region.y),
                  };
                } else {
                  groups.push({
                    rawText: text,
                    sentenceText: text,
                    region,
                  });
                }

                return groups;
              }, [])
              .filter((item) => item.sentenceText.trim().length >= 2);

      const lineCandidates =
        blockCandidates.length > 0 || groupedWordCandidates.length > 0
          ? []
          : bestScan.lines
              .map((line) => {
                const rawText = cleanOCRText(line.text ?? "");
                const sentenceText = normalizeTextForTranslation(
                  rawText,
                  bestScan.recognitionFamily,
                );
                const bbox = line.bbox;

                if (!bbox || !sentenceText) {
                  return null;
                }

                const width = Math.max(1, bbox.x1 - bbox.x0);
                const height = Math.max(1, bbox.y1 - bbox.y0);

                if (
                  width < processedCanvas.width * 0.012 ||
                  height < processedCanvas.height * 0.009 ||
                  sentenceText.length < 2
                ) {
                  return null;
                }

                return {
                  rawText,
                  sentenceText,
                  region: toOriginalRegion(bbox),
                };
              })
              .filter(
                (
                  item,
                ): item is {
                  rawText: string;
                  sentenceText: string;
                  region: SelectionRect;
                } => item !== null,
              );

      const candidates =
        blockCandidates.length > 0
          ? blockCandidates
          : groupedWordCandidates.length > 0
            ? groupedWordCandidates
            : lineCandidates;

      if (candidates.length === 0) {
        setOcrText("Không tìm thấy chữ rõ");
        return;
      }

      const translatedItems = await Promise.all(
        candidates.map(async (item) => ({
          ...item,
          translatedText: await translateText(
            item.sentenceText,
            targetLanguage,
            sourceLanguage,
            undefined,
            "google",
            { googleWebOnly: true },
          ),
        })),
      );

      const nextOverlays: TranslationOverlay[] = translatedItems.map(
        (item) => ({
          id: createOverlayId(currentImage.id, item.region),
          x: item.region.x,
          y: item.region.y,
          width: item.region.width,
          height: item.region.height,
          ocrText: item.rawText,
          sentenceText: item.sentenceText,
          translatedText: item.translatedText,
        }),
      );

      setOverlaysByImage((prev) => ({
        ...prev,
        [currentImage.id]: [...(prev[currentImage.id] ?? []), ...nextOverlays],
      }));

      if (nextOverlays[0]) {
        setActiveOverlayId(nextOverlays[0].id);
        setEditorSentence(nextOverlays[0].sentenceText);
        setEditorTranslation(nextOverlays[0].translatedText);
      }

      setOcrText(
        `Full image scan complete. Added ${nextOverlays.length} translated text regions.`,
      );
    } catch (error) {
      console.error(error);
      setOcrText("Full image scan failed.");
    } finally {
      setIsProcessing(false);
    }
  };

  const selectPage = (index: number) => {
    setCurrentIndex(index);
    drawImage(images[index].url);
    setActiveOverlayId(null);
    setDraftSelection(null);
    setDraftOcrText("");
    setOcrText("");
    setEditorSentence("");
    setEditorTranslation("");
    setSelection({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
  };

  const loadImages = (uploadedFiles: FileList | File[]) => {
    const fileArray = Array.from(uploadedFiles);

    const nextImages = fileArray.map((file) => ({
      id: createImageId(file),
      url: URL.createObjectURL(file),
    }));

    if (nextImages.length === 0) return;

    setImages((prev) => {
      const existingIds = new Set(prev.map((image) => image.id));

      const uniqueNewImages = nextImages.filter(
        (image) => !existingIds.has(image.id),
      );

      if (prev.length === 0 && uniqueNewImages[0]) {
        setCurrentIndex(0);
        drawImage(uniqueNewImages[0].url);
      }

      return [...prev, ...uniqueNewImages];
    });
  };

  const deletePage = (index: number) => {
    const targetImage = images[index];

    if (!targetImage) return;

    URL.revokeObjectURL(targetImage.url);

    const nextImages = images.filter((_, current) => current !== index);

    setImages(nextImages);
    setOverlaysByImage((prev) => {
      const nextOverlays = { ...prev };
      delete nextOverlays[targetImage.id];
      return nextOverlays;
    });

    if (nextImages.length === 0) {
      setCurrentIndex(0);
      setActiveOverlayId(null);
      setDraftSelection(null);
      setDraftOcrText("");
      setOcrText("");
      setEditorSentence("");
      setEditorTranslation("");
      setSelection({
        x: 0,
        y: 0,
        width: 0,
        height: 0,
      });
      return;
    }

    const nextIndex = Math.min(
      currentIndex > index ? currentIndex - 1 : currentIndex,
      nextImages.length - 1,
    );

    setCurrentIndex(nextIndex);
    drawImage(nextImages[nextIndex].url);
  };

  const movePage = (fromIndex: number, direction: "left" | "right") => {
    const toIndex = direction === "left" ? fromIndex - 1 : fromIndex + 1;

    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= images.length ||
      toIndex >= images.length
    ) {
      return;
    }

    const nextImages = [...images];
    const [movedImage] = nextImages.splice(fromIndex, 1);
    nextImages.splice(toIndex, 0, movedImage);

    setImages(nextImages);

    if (currentIndex === fromIndex) {
      setCurrentIndex(toIndex);
    } else if (currentIndex > fromIndex && currentIndex <= toIndex) {
      setCurrentIndex(currentIndex - 1);
    } else if (currentIndex < fromIndex && currentIndex >= toIndex) {
      setCurrentIndex(currentIndex + 1);
    }
  };

  const mergeImages = async () => {
    if (images.length < 2) {
      setOcrText("Cần ít nhất 2 ảnh để ghép.");
      return;
    }

    try {
      setIsProcessing(true);
      setOcrText("Đang sắp xếp và ghép ảnh...");

      // ===== SẮP XẾP ẢNH THEO ĐÚNG THỨ TỰ =====
      const sortedImages = [...images].sort((a, b) => {
        // Lấy số thứ tự từ id (ưu tiên số cuối cùng)
        const getNumber = (str: string) => {
          const matches = str.match(/(\d+)/g);
          if (matches && matches.length > 0) {
            return parseInt(matches[matches.length - 1]);
          }
          return 0;
        };

        const numA = getNumber(a.id);
        const numB = getNumber(b.id);

        // So sánh số
        if (numA !== numB) {
          return numA - numB;
        }

        // Fallback: so sánh theo index trong mảng gốc
        return images.indexOf(a) - images.indexOf(b);
      });

      // Log để debug
      console.log("Thứ tự ảnh sau khi sắp xếp:");
      sortedImages.forEach((img, i) => {
        console.log(`${i + 1}: ${img.id}`);
      });

      // ===== GHÉP TỪNG BATCH =====
      // Ghép toàn bộ chương thành một ảnh dọc để người dùng cuộn liên tục.
      // Nếu chương vượt giới hạn canvas của trình duyệt thì canvas sẽ báo lỗi
      // và luồng hiện tại sẽ thông báo thay vì âm thầm chia ảnh.
      const BATCH_SIZE = sortedImages.length;
      const imageBatches = [];
      for (let i = 0; i < sortedImages.length; i += BATCH_SIZE) {
        imageBatches.push(sortedImages.slice(i, i + BATCH_SIZE));
      }

      const mergedImages: UploadedImage[] = [];

      for (let batchIndex = 0; batchIndex < imageBatches.length; batchIndex++) {
        const batch = imageBatches[batchIndex];
        const startPage = batchIndex * BATCH_SIZE + 1;
        const endPage = Math.min(
          (batchIndex + 1) * BATCH_SIZE,
          sortedImages.length,
        );

        setOcrText(
          `Đang ghép trang ${startPage} → ${endPage} (batch ${batchIndex + 1}/${imageBatches.length})...`,
        );

        // Tải ảnh trong batch (giữ đúng thứ tự)
        const loadedImages: HTMLImageElement[] = [];
        for (const image of batch) {
          try {
            const img = await loadImageElement(image.url);
            loadedImages.push(img);
          } catch (err) {
            console.warn(`Bỏ qua ảnh lỗi: ${image.id}`, err);
          }
        }

        if (loadedImages.length < 2) continue;

        // Tính kích thước ảnh ghép
        const maxWidth = 1200;
        const mergedWidth = Math.min(
          maxWidth,
          Math.max(...loadedImages.map((img) => Math.min(img.width, maxWidth))),
        );

        const mergedHeight = loadedImages.reduce((total, img) => {
          const scale = Math.min(1, maxWidth / img.width);
          return total + Math.round(img.height * scale);
        }, 0);

        const mergedCanvas = document.createElement("canvas");
        mergedCanvas.width = mergedWidth;
        mergedCanvas.height = mergedHeight;

        const ctx = mergedCanvas.getContext("2d");
        if (!ctx) continue;

        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, mergedWidth, mergedHeight);

        let offsetY = 0;
        for (const img of loadedImages) {
          const scale = Math.min(1, maxWidth / img.width);
          const drawWidth = Math.round(img.width * scale);
          const drawHeight = Math.round(img.height * scale);
          ctx.drawImage(img, 0, offsetY, drawWidth, drawHeight);
          offsetY += drawHeight;
        }

        let mergedBlob = await new Promise<Blob | null>((resolve) => {
          mergedCanvas.toBlob(resolve, "image/png");
        });

        if (!mergedBlob || mergedBlob.size > 5 * 1024 * 1024) {
          mergedBlob = await new Promise<Blob | null>((resolve) => {
            mergedCanvas.toBlob(resolve, "image/jpeg", 0.8);
          });
        }

        if (!mergedBlob) continue;

        // Đặt tên có số trang rõ ràng
        const mergedImage: UploadedImage = {
          id: `merged_${String(batchIndex + 1).padStart(2, "0")}_pages_${startPage}-${endPage}`,
          url: URL.createObjectURL(mergedBlob),
        };

        mergedImages.push(mergedImage);
      }

      if (mergedImages.length === 0) {
        setOcrText("Không thể ghép ảnh nào.");
        return;
      }

      // Giữ nguyên ảnh gốc trong danh sách đã lấy. Ảnh ghép chỉ là các
      // trang sắp xếp bổ sung, không thay thế hoặc xoá ảnh nguồn.
      setImages((previous) => [
        ...previous.filter((image) => !image.id.startsWith("merged_")),
        ...mergedImages,
      ]);
      const firstMergedIndex = images.filter((image) => !image.id.startsWith("merged_")).length;
      setCurrentIndex(firstMergedIndex);
      drawImage(mergedImages[0].url);

      setOcrText(
        `Đã ghép ${sortedImages.length} ảnh thành ${mergedImages.length} trang.`,
      );
    } catch (error) {
      console.error("Merge error:", error);
      setOcrText(
        "Không thể ghép ảnh: " +
          (error instanceof Error ? error.message : "Lỗi không xác định"),
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const uploadedFiles = e.target.files;

    if (!uploadedFiles || uploadedFiles.length === 0) {
      return;
    }

    loadImages(uploadedFiles);
  };

  const handleDrop = (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);

    const droppedFiles = e.dataTransfer.files;

    if (!droppedFiles || droppedFiles.length === 0) {
      return;
    }

    loadImages(droppedFiles);
  };

  const handleTranslateText = async (textOverride?: string) => {
    const textToTranslate = textOverride ?? textInput;
    if (!textToTranslate.trim()) return;
    let latestProgressiveText = textToTranslate;

    try {
      setIsTranslatingText(true);
      setTextTranslationError(null);
      setTextTranslationProgress({ completed: 0, total: 0 });
      setTextChunkMappings([]);
      setTextOutput(textToTranslate);
      const translatedBySource = new Map<string, string>();

      const translated = await translateText(
        textToTranslate,
        textTargetLanguage,
        textSourceLanguage,
        (chunk, index, total, sourceChunk) => {
          setTextTranslationProgress((current) => ({
            completed: Math.max(current.completed, index + 1),
            total: total || current.total,
          }));
          if (sourceChunk) translatedBySource.set(sourceChunk, chunk);
          if (sourceChunk) {
            setTextChunkMappings((current) => {
              const next = [...current];
              next[index] = { source: sourceChunk, translated: chunk };
              return next;
            });
          }
          let progressiveText = textToTranslate;
          for (const [sourceText, translatedText] of translatedBySource) {
            progressiveText = progressiveText.split(sourceText).join(translatedText);
          }
          latestProgressiveText = progressiveText;
          setTextOutput(progressiveText);
        },
        textTranslationModel,
      );

      // Không dùng danh sách chunk làm kết quả cuối: nếu provider trả thiếu
      // một phần thì join() sẽ ghi đè mất phần gốc chưa dịch.
      setTextOutput(
        latestProgressiveText !== textToTranslate
          ? latestProgressiveText
          : translated,
      );
    } catch (error) {
      console.error(error);
      // Giữ nguyên các đoạn đã dịch và phần gốc chưa dịch khi stream bị ngắt.
      setTextOutput(latestProgressiveText);
      setTextTranslationError(error instanceof Error ? error.message : "Dịch văn bản thất bại.");
    } finally {
      setIsTranslatingText(false);
    }
  };

  const appendGeneratedImage = async (
    canvas: HTMLCanvasElement,
    prefix: string,
    statusMessage: string,
  ) => {
    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/png");
    });

    if (!blob) {
      setImageToolStatus("Could not generate the new image.");
      return;
    }

    generatedImageCountRef.current += 1;

    const nextImage: UploadedImage = {
      id: [
        prefix,
        generatedImageCountRef.current,
        currentImage?.id ?? "generated",
      ].join("__"),
      url: URL.createObjectURL(blob),
    };

    setImages((prev) => {
      const nextImages = [...prev, nextImage];
      setCurrentIndex(nextImages.length - 1);
      drawImage(nextImage.url);
      return nextImages;
    });

    clearSelection();
    setImageToolStatus(statusMessage);
  };

  const cropCurrentImage = async () => {
    try {
      if (!currentImage || !imageRef.current || !canvasRef.current) {
        return;
      }

      if (
        selection.width < MIN_SELECTION_SIZE ||
        selection.height < MIN_SELECTION_SIZE
      ) {
        setImageToolStatus("Select an area first to crop.");
        return;
      }

      const canvas = canvasRef.current;
      const originalImage = imageRef.current;
      const displayWidth = canvas.getBoundingClientRect().width || canvas.width;
      const displayHeight =
        canvas.getBoundingClientRect().height || canvas.height;

      const scaleX = originalImage.width / displayWidth;
      const scaleY = originalImage.height / displayHeight;

      const sourceCanvas = document.createElement("canvas");
      sourceCanvas.width = originalImage.width;
      sourceCanvas.height = originalImage.height;

      const sourceCtx = sourceCanvas.getContext("2d");

      if (!sourceCtx) return;

      sourceCtx.drawImage(
        originalImage,
        0,
        0,
        originalImage.width,
        originalImage.height,
      );

      const croppedCanvas = extractCanvasRegion(sourceCanvas, {
        x: selection.x * scaleX,
        y: selection.y * scaleY,
        width: selection.width * scaleX,
        height: selection.height * scaleY,
      });

      await appendGeneratedImage(
        croppedCanvas,
        "cropped",
        "Cropped image created as a new page.",
      );
    } catch (error) {
      console.error(error);
      setImageToolStatus("Failed to crop image.");
    }
  };

  const removeBackgroundFromCurrentImage = async () => {
    try {
      if (!currentImage || !imageRef.current) {
        return;
      }

      setIsProcessing(true);

      const originalImage = imageRef.current;
      const sourceCanvas = document.createElement("canvas");
      sourceCanvas.width = originalImage.width;
      sourceCanvas.height = originalImage.height;

      const sourceCtx = sourceCanvas.getContext("2d");

      if (!sourceCtx) return;

      sourceCtx.drawImage(
        originalImage,
        0,
        0,
        originalImage.width,
        originalImage.height,
      );

      const transparentCanvas = removeBackgroundFromCanvas(sourceCanvas, {
        strength: removeBackgroundStrength,
      });

      await appendGeneratedImage(
        transparentCanvas,
        "bg-removed",
        "Background removed and saved as a new page.",
      );
    } catch (error) {
      console.error(error);
      setImageToolStatus("Failed to remove background.");
    } finally {
      setIsProcessing(false);
    }
  };

  const downloadCurrentImage = async () => {
    try {
      if (!currentImage) return;

      const link = document.createElement("a");
      link.href = currentImage.url;
      link.download = `${currentImage.id}.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (error) {
      console.error(error);
      setImageToolStatus("Failed to download current image.");
    }
  };

  const clampSelection = (
    nextSelection: SelectionRect,
    bounds: { width: number; height: number },
  ) => {
    const width = Math.max(
      MIN_SELECTION_SIZE,
      Math.min(nextSelection.width, bounds.width),
    );
    const height = Math.max(
      MIN_SELECTION_SIZE,
      Math.min(nextSelection.height, bounds.height),
    );
    const x = Math.max(0, Math.min(nextSelection.x, bounds.width - width));
    const y = Math.max(0, Math.min(nextSelection.y, bounds.height - height));

    return { x, y, width, height };
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLDivElement>) => {
    const canvas = canvasRef.current;

    if (!canvas) return null;

    const rect = canvas.getBoundingClientRect();

    return {
      x: Math.max(0, Math.min(e.clientX - rect.left, rect.width)),
      y: Math.max(0, Math.min(e.clientY - rect.top, rect.height)),
      bounds: {
        width: rect.width,
        height: rect.height,
      },
    };
  };

  const scanEntireImage = async () => {
    try {
      if (!currentImage || !imageRef.current) return;

      const originalImage = imageRef.current;
      const chunkHeight = Math.max(400, Math.min(6000, Math.round(ocrChunkHeight)));
      const overlap = Math.min(120, Math.round(chunkHeight * 0.08));
      const recognitionLanguages = getRecognitionLanguages(sourceLanguage);
      const chunks: Array<{
        chunk: number;
        y: number;
        height: number;
        language: string;
        confidence: number;
        text: string;
        lines: Array<{ text: string; bbox?: OCRLine['bbox'] }>;
      }> = [];

      setIsProcessing(true);
      setOcrText(`Đang quét OCR theo vùng cao ${chunkHeight}px...`);
      console.groupCollapsed(
        `[Readora OCR] ${currentImage.id} | source=${sourceLanguage} | chunkHeight=${chunkHeight}px`,
      );
      console.info('OCR model: Tesseract.js multi-pass (sparse + auto + single-block, grouped by bbox)');

      // Detect the whole page once. Chunking is only for scheduling OCR work;
      // running the 1024px ONNX detector once per chunk made long pages slow.
      let pageDetections: Awaited<ReturnType<typeof detectComicText>> = [];
      try {
        const detectionCanvas = document.createElement('canvas');
        detectionCanvas.width = originalImage.width;
        detectionCanvas.height = originalImage.height;
        detectionCanvas.getContext('2d')?.drawImage(originalImage, 0, 0);
        pageDetections = await detectComicText(detectionCanvas);
        console.info(`[ComicTextDetector] page: ${pageDetections.length} boxes`);
      } catch (detectorError) {
        console.warn('[ComicTextDetector] page detection failed; using Tesseract fallback', detectorError);
      }

      for (let y = 0, chunkIndex = 1; y < originalImage.height; chunkIndex += 1) {
        const sourceHeight = Math.min(chunkHeight, originalImage.height - y);
        const sourceCanvas = document.createElement('canvas');
        sourceCanvas.width = originalImage.width;
        sourceCanvas.height = sourceHeight;
        const sourceContext = sourceCanvas.getContext('2d');
        if (!sourceContext) break;
        sourceContext.drawImage(
          originalImage,
          0,
          y,
          originalImage.width,
          sourceHeight,
          0,
          0,
          sourceCanvas.width,
          sourceCanvas.height,
        );

        const preparedCanvas = preprocessForFullPageManga(sourceCanvas);
        const rawCanvas = document.createElement('canvas');
        rawCanvas.width = Math.round(sourceCanvas.width * 1.9);
        rawCanvas.height = Math.round(sourceCanvas.height * 1.9);
        const rawContext = rawCanvas.getContext('2d');
        if (!rawContext) break;
        rawContext.imageSmoothingEnabled = true;
        rawContext.imageSmoothingQuality = 'high';
        rawContext.drawImage(sourceCanvas, 0, 0, rawCanvas.width, rawCanvas.height);
        const binaryCanvas = preprocessCanvas(rawCanvas);
        const candidates: OCRCandidate[] = [];
        const resultByLabel = new Map<string, { lines: OCRLine[]; confidence: number }>();
        let usedComicDetector = false;

        // ComicTextDetector finds speech/text regions first. OCR each crop as
        // one block so neighbouring panels cannot be merged together.
        try {
          const detectedBoxes = pageDetections
            .filter((box) => box.y < y + sourceHeight && box.y + box.height > y)
            .map((box) => ({ ...box, y: box.y - y }));
          console.info(`[ComicTextDetector] chunk ${chunkIndex}: ${detectedBoxes.length} boxes`);
          console.table(detectedBoxes);
          const detectorLanguage = recognitionLanguages[0] ?? sourceLanguage;
          const detectorLines: OCRLine[] = [];
          let detectorConfidence = 0;
          for (const box of detectedBoxes.slice(0, 8)) {
            const padding = 10;
            const crop = extractCanvasRegion(sourceCanvas, {
              x: Math.max(0, box.x - padding),
              y: Math.max(0, box.y - padding),
              width: Math.min(sourceCanvas.width - Math.max(0, box.x - padding), box.width + padding * 2),
              height: Math.min(sourceCanvas.height - Math.max(0, box.y - padding), box.height + padding * 2),
            });
            const enlarged = document.createElement('canvas');
            enlarged.width = crop.width * 3;
            enlarged.height = crop.height * 3;
            enlarged.getContext('2d')?.drawImage(crop, 0, 0, enlarged.width, enlarged.height);
            const result = await recognizeWithLayout(enlarged, detectorLanguage, Tesseract.PSM.SINGLE_BLOCK);
            const text = cleanGroupedOCRText(result.data.text ?? '');
            if (!text) continue;
            const confidence = result.data.confidence ?? 0;
            detectorConfidence += confidence;
            detectorLines.push({
              text,
              bbox: {
                x0: box.x * 1.9,
                y0: box.y * 1.9,
                x1: (box.x + box.width) * 1.9,
                y1: (box.y + box.height) * 1.9,
              },
            });
          }
          if (detectorLines.length > 0) {
            usedComicDetector = true;
            const detectorText = cleanGroupedOCRText(
              detectorLines.map((line) => line.text).join('\n'),
            );
            candidates.push({
              cleanedText: detectorText,
              textForTranslation: detectorText,
              confidence: detectorConfidence / detectorLines.length,
              score: detectorConfidence / detectorLines.length + Math.min(detectorText.length, 600) * 0.08,
              label: `${detectorLanguage}:detector`,
              scriptRatio: 1,
              languageFamily: getLanguageFamily(detectorLanguage),
            });
            resultByLabel.set(`${detectorLanguage}:detector`, {
              lines: detectorLines,
              confidence: detectorConfidence / detectorLines.length,
            });
          }
        } catch (detectorError) {
          console.warn('[ComicTextDetector] unavailable; using Tesseract fallback', detectorError);
        }

        if (!usedComicDetector) for (const language of recognitionLanguages) {
          for (const [variant, canvas] of [
            ['raw', rawCanvas],
            ['processed', preparedCanvas],
            ['binary', binaryCanvas],
          ] as const) {
            for (const [mode, pageSegMode] of [
              ['sparse', Tesseract.PSM.SPARSE_TEXT],
              ['auto', Tesseract.PSM.AUTO],
              ['block', Tesseract.PSM.SINGLE_BLOCK],
            ] as const) {
            const result = await recognizeWithLayout(
              canvas,
              language,
              pageSegMode,
            );

            // Tesseract.js v7 may omit `lines`; blocks/words still contain boxes.
            const lines = (result.data.blocks ?? []).flatMap((block) =>
              block.paragraphs?.flatMap((paragraph) => paragraph.lines ?? []) ??
              [{ text: block.text ?? '', bbox: block.bbox }],
            ).filter((line) => line.text.trim());
            const fallbackLines = lines.length > 0
              ? lines
              : (result.data.blocks ?? []).flatMap((block) =>
                  block.paragraphs?.flatMap((paragraph) =>
                    paragraph.lines?.flatMap((line) => line.words ?? []) ?? [],
                  ) ?? [],
                ).filter((word) => word.text.trim());
            const groupedLines = mergeOCRLines(fallbackLines);
            const linesForRecognition = sortOCRLinesMangaOrder(
              groupedLines.length > 0 ? groupedLines : fallbackLines,
            ).map((line) => ({
              ...line,
              text: cleanGroupedOCRText(line.text),
            }));
            const family = getLanguageFamily(language);
            const rawText = reorderVerticalLines(linesForRecognition, family) || result.data.text;
            const cleanedText = cleanOCRText(rawText);
            const textForTranslation = normalizeTextForTranslation(cleanedText, family);
            if (!textForTranslation) continue;
            const confidence = result.data.confidence ?? 0;
            const { japaneseRatio, koreanRatio, hanRatio } = getScriptStats(textForTranslation);
            const scriptRatio = family === 'jpn' ? japaneseRatio : family === 'kor' ? koreanRatio : family === 'chi_sim' ? hanRatio : 1;
            const label = `${language}:${variant}:${mode}`;
            candidates.push({
              cleanedText,
              textForTranslation,
              confidence,
              // A high confidence result can still contain only one bubble.
              // Add a small coverage bonus so the full-page candidate is not
              // discarded merely because it recognized fewer characters.
              score:
                getOCRScore(textForTranslation, confidence, language) +
                Math.min(textForTranslation.length, 600) * 0.08,
              label,
              scriptRatio,
              languageFamily: family,
            });
            resultByLabel.set(label, { lines: linesForRecognition, confidence });
            }
          }
        }

        const best = chooseBestCandidate(candidates, sourceLanguage);
        if (best) {
          const scanResult = resultByLabel.get(best.label);
          const variantScale = best.label.endsWith(':raw') ? 1.9 : 1.9;
          const lines = (scanResult?.lines ?? []).map((line) => ({
            ...line,
            bbox: line.bbox
              ? {
                  x0: line.bbox.x0 / variantScale,
                  y0: line.bbox.y0 / variantScale + y,
                  x1: line.bbox.x1 / variantScale,
                  y1: line.bbox.y1 / variantScale + y,
                }
              : undefined,
          }));
          const item = {
            chunk: chunkIndex,
            y,
            height: sourceHeight,
            language: best.label.split(':')[0],
            confidence: best.confidence,
            text: best.cleanedText,
            lines,
          };
          chunks.push(item);
          console.group(`[OCR chunk ${chunkIndex}] y=${y}-${y + sourceHeight}`);
          console.info('language:', item.language, 'confidence:', item.confidence);
          console.info('text:', item.text || '(empty)');
          console.table(lines.map((line) => ({ text: line.text, ...line.bbox })));
          console.groupEnd();
        } else {
          console.info(`[OCR chunk ${chunkIndex}] y=${y}-${y + sourceHeight}: no text`);
        }

        setOcrText(`Đã quét ${Math.min(originalImage.height, y + sourceHeight)}/${originalImage.height}px — tìm thấy ${chunks.length} vùng có chữ.`);
        if (y + sourceHeight >= originalImage.height) break;
        y += Math.max(1, sourceHeight - overlap);
      }

      console.info('[Readora OCR] complete', chunks);
      try {
        if (process.env.NODE_ENV !== 'production') await fetch('/api/ocr-log', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageId: currentImage.id,
            sourceLanguage,
            chunkHeight,
            chunks,
          }),
        });
      } catch (logError) {
        console.error('[Readora OCR] could not send server log', logError);
      }
      console.groupEnd();
      setOcrText(
        chunks.length
          ? `OCR xong: ${chunks.length} vùng. Kết quả thô đã được ghi trong Console (F12). Chưa dịch.`
          : 'OCR xong nhưng chưa tìm thấy chữ. Kết quả chi tiết đã ghi trong Console (F12).',
      );
    } catch (error) {
      console.error('[Readora OCR] failed', error);
      setOcrText('OCR thất bại. Xem lỗi trong Console (F12).');
    } finally {
      setIsProcessing(false);
    }
  };

  const testRapidOCR = async (useComicDetector = false) => {
    if (!currentImage) return;
    const totalStarted = performance.now();
    try {
      setIsProcessing(true);
      const response = await fetch(currentImage.url);
      const blob = await response.blob();
      const imageBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error ?? new Error('Không đọc được ảnh'));
        reader.readAsDataURL(blob);
      });
      let detectorBoxes: Awaited<ReturnType<typeof detectComicText>> = [];
      const detectorStarted = performance.now();
      if (useComicDetector && imageRef.current) {
        const isolated = Boolean((navigator as Navigator & { crossOriginIsolated?: boolean }).crossOriginIsolated);
        if (!isolated) {
          console.warn('[ComicTextDetector] browser is not cross-origin isolated; skipping detector immediately');
        } else {
        try {
          const detectionCanvas = document.createElement('canvas');
          detectionCanvas.width = imageRef.current.naturalWidth || imageRef.current.width || 1;
          detectionCanvas.height = imageRef.current.naturalHeight || imageRef.current.height || 1;
          detectionCanvas.getContext('2d')?.drawImage(imageRef.current, 0, 0);
          detectorBoxes = await Promise.race([
            detectComicText(detectionCanvas),
            new Promise<never>((_, reject) => window.setTimeout(() => reject(new Error('timeout 15s')), 15_000)),
          ]);
        } catch (detectorError) {
          console.warn('[ComicTextDetector] skipped:', detectorError);
        }
        }
      }
      const detectorMs = Math.round(performance.now() - detectorStarted);
      const requestStarted = performance.now();
      const result = await fetch('/api/rapid-ocr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64, boxes: detectorBoxes }),
      });
      const data = await result.json();
      if (!result.ok) throw new Error(data.error || `RapidOCR lỗi (${result.status})`);
      const requestMs = Math.round(performance.now() - requestStarted);
      const totalMs = Math.round(performance.now() - totalStarted);
      const rapidRows = (data.results ?? []) as Array<{
        text: string;
        raw_text?: string;
        confidence: number;
        bbox: Array<[number, number]>;
      }>;
      const words = rapidRows.filter((item) => item.confidence >= 0.7);
      // Do not merge by Y: words from separate manga panels often share the
      // same row and would otherwise become one giant, incorrect bounding box.
      const mergedRows = words.slice().sort((a, b) => {
        const yDiff = a.bbox[0][1] - b.bbox[0][1];
        return Math.abs(yDiff) > 50 ? yDiff : b.bbox[0][0] - a.bbox[0][0];
      });
      console.group(`[RapidOCR] ${currentImage.id}`);
      console.info('timings:', {
        detector_ms: useComicDetector ? detectorMs : 0,
        api_round_trip_ms: requestMs,
        rapidocr_ms: data.elapsed_ms,
        engine_ready_ms: data.timings?.engine_ready_ms,
        recognition_ms: data.timings?.recognition_ms,
        total_ms: totalMs,
      });
      console.info('count:', mergedRows.length);
      console.table(mergedRows.map((item) => ({
        text: item.text,
        confidence: item.confidence,
        bbox: JSON.stringify(item.bbox),
      })));
      console.groupEnd();
      setOcrText(`RapidOCR xong: ${mergedRows.length} dòng trong ${totalMs}ms (OCR ${data.elapsed_ms}ms). Xem Console (F12).`);
    } catch (error) {
      console.error('[RapidOCR] failed:', error);
      setOcrText(`RapidOCR thất bại: ${error instanceof Error ? error.message : 'lỗi không xác định'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const testRapidOCRWithComicDetector = () => testRapidOCR(true);
  const cancelScan = useCallback(() => {
    scanCancellationRef.current += 1;
    setIsProcessing(false);
  }, []);

  const scanWithGGLens = async (translateDuringScan = false, targetImage?: UploadedImage) => {
    trackEvent('ocr_scan_start', { auto_translate: translateDuringScan });
    const scanImage = targetImage ?? currentImage;
    if (!scanImage) return;
    const scanRunId = scanCancellationRef.current;
    const series = getReaderSeries();
    const isCancelled = () => scanCancellationRef.current !== scanRunId;
    const visibleImageBeforeScan = imageRef.current;
      // Mỗi lần quét là một bộ kết quả mới của đúng ảnh này. Xoá trước cả
      // khi chạy nền để các overlay cũ không thể chồng lên kết quả mới.
      setOverlaysByImage((previous) => ({ ...previous, [scanImage.id]: [] }));
      setPendingGGSegments((previous) => ({ ...previous, [scanImage.id]: [] }));
    const started = performance.now();
    try {
      setIsProcessing(true);
      // Đợt 4B: trang MangaDex/Rawkuma đã có người dịch thì lấy lại khung chữ + bản dịch,
      // bỏ qua Lens và Google Dịch; màu nền và miếng vá xóa chữ tính lại trên máy.
      if (translateDuringScan && isPageCacheable(scanImage.url)) {
        const cached = await loadCachedPage(scanImage.url, targetLanguage, series);
        await waitForSeriesTitles(series);
        if (isCancelled()) return;
        if (cached) {
          const cachedImage = imageRef.current?.src === scanImage.url
            ? imageRef.current
            : await loadImageElement(scanImage.url);
          if (isCancelled()) return;
          const width = cachedImage.naturalWidth || cachedImage.width;
          const height = cachedImage.naturalHeight || cachedImage.height;
          // Ảnh khác kích thước (nguồn đổi ảnh) thì coi như chưa có cache, quét lại bình thường.
          if (width === cached.width && height === cached.height) {
            if (!targetImage || targetImage.id === currentImage?.id) imageRef.current = cachedImage;
            // Đợt 5I-1: bản cũ trong cache có thể còn chữ hiệu ứng/quảng cáo → lọc lại trên máy.
            const dialogueContext = buildNonDialogueContext(
              cached.overlays.map((item) => ({ text: item.ocrText, box: item.textBox ?? item, textBoxes: item.textBoxes })),
              cachedImage, width, height,
            );
            const cachedSkipped: Array<{ text: string; reason: string }> = [];
            const cachedOverlays: TranslationOverlay[] = cached.overlays.filter((item) => {
              const reason = isPreservedSkillName(item.ocrText, series ?? null)
                ? 'ten-chieu'
                : isSeriesTitleText(item.ocrText, series ?? null)
                  ? 'ten-truyen'
                  : classifyNonDialogue({ text: item.ocrText, box: item.textBox ?? item, textBoxes: item.textBoxes }, dialogueContext);
              if (reason) cachedSkipped.push({ text: item.ocrText, reason });
              return !reason;
            }).map((item) => {
              const box = { x: item.x, y: item.y, width: item.width, height: item.height };
              const colors = sampleOverlayColors(cachedImage, box, width, height) ?? {};
              const bubbleBox = findBubbleInterior(
                cachedImage, item.textBox ?? box, width, height, item.translatedText,
                cached.overlays.filter((other) => other !== item).map((other) => other.textBox ?? other),
                item.textBoxes,
              );
              // Đợt 10E: có hình bong bóng khép kín thì xóa sạch vùng chữ bên trong bong bóng.
              const patch = eraseTextPatch(cachedImage, box, width, height, item.textBoxes, bubbleBox);
              const sourceStyle = measureSourceText(cachedImage, item.textBoxes, width, height);
              return {
                ...item,
                id: createOverlayId(scanImage.id, box),
                sentenceText: item.ocrText,
                transparentBackground: true,
                ...colors,
                ...(patch ? { patch } : {}),
                ...(bubbleBox ? { bubbleBox } : {}),
                ...(sourceStyle ? { sourceStyle } : {}),
              };
            });
            if (cachedSkipped.length) console.info('[Readora lọc thoại] bỏ qua:', JSON.stringify(cachedSkipped));
            setOverlaysByImage((previous) => ({ ...previous, [scanImage.id]: cachedOverlays }));
            setOcrText(`Dùng bản dịch có sẵn: ${cachedOverlays.length} vùng, không cần quét lại.`);
            return [];
          }
        }
      }
      const response = await fetch(scanImage.url);
      if (isCancelled()) return;
      const blob = await response.blob();
      const mime = (['image/jpeg', 'image/png', 'image/webp', 'image/bmp', 'image/tiff', 'image/heic', 'image/x-icon'] as string[]).includes(blob.type)
        ? blob.type
        : 'image/jpeg';
      const data = new Uint8Array(await blob.arrayBuffer());
      if (isCancelled()) return;
      const image = imageRef.current?.src === scanImage.url
        ? imageRef.current
        : await loadImageElement(scanImage.url);
      if (!targetImage || targetImage.id === currentImage?.id) imageRef.current = image;
      // GG Lens cung cấp text và tọa độ. Việc ghi đè dùng trực tiếp vùng OCR,
      // không phụ thuộc vào detector bong bóng.
      const detectedBubbleBoxes: Array<{
        x: number;
        y: number;
        width: number;
        height: number;
        confidence: number;
        points: Array<{ x: number; y: number }>;
      }> = [];
      const lens = new LensCore();
      const sourceWidth = image.naturalWidth || image.width;
      const sourceHeight = image.naturalHeight || image.height;
      const regionScale = Math.min(1, 800 / sourceWidth, 800 / sourceHeight);
      const regionWidth = Math.max(1, Math.round(sourceWidth * regionScale));
      const regionHeight = Math.max(1, Math.round(sourceHeight * regionScale));
      const regionCanvas = document.createElement('canvas');
      regionCanvas.width = regionWidth;
      regionCanvas.height = regionHeight;
      const regionContext = regionCanvas.getContext('2d', { willReadFrequently: true });
      const whiteRegionLabels = new Int32Array(regionWidth * regionHeight);
      whiteRegionLabels.fill(-1);
      const validWhiteRegions = new Set<number>();
      const whiteRegionBounds = new Map<number, { x: number; y: number; width: number; height: number }>();
      if (regionContext) {
        regionContext.drawImage(image, 0, 0, regionWidth, regionHeight);
        const pixels = regionContext.getImageData(0, 0, regionWidth, regionHeight).data;
        const isWhite = (x: number, y: number) => {
          const offset = (y * regionWidth + x) * 4;
          return pixels[offset] > 220 && pixels[offset + 1] > 220 && pixels[offset + 2] > 220;
        };
        let regionId = 0;
        const queue = new Int32Array(regionWidth * regionHeight);
        for (let start = 0; start < whiteRegionLabels.length; start += 1) {
          if (whiteRegionLabels[start] !== -1 || !isWhite(start % regionWidth, Math.floor(start / regionWidth))) continue;
          let head = 0;
          let tail = 0;
          queue[tail++] = start;
          whiteRegionLabels[start] = regionId;
          let area = 0;
          let minX = regionWidth;
          let minY = regionHeight;
          let maxX = 0;
          let maxY = 0;
          while (head < tail) {
            const current = queue[head++];
            const x = current % regionWidth;
            const y = Math.floor(current / regionWidth);
            area += 1;
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x);
            maxY = Math.max(maxY, y);
            for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]] as Array<[number, number]>) {
              if (nx < 0 || ny < 0 || nx >= regionWidth || ny >= regionHeight) continue;
              const next = ny * regionWidth + nx;
              if (whiteRegionLabels[next] !== -1 || !isWhite(nx, ny)) continue;
              whiteRegionLabels[next] = regionId;
              queue[tail++] = next;
            }
          }
          const componentWidth = maxX - minX + 1;
          const componentHeight = maxY - minY + 1;
          const componentArea = componentWidth * componentHeight;
          // A page/panel background is usually one enormous white component.
          // It must not become a fake speech bubble just because OCR boxes touch it.
          if (
            area >= 40 &&
            componentArea <= regionWidth * regionHeight * 0.2 &&
            componentWidth <= regionWidth * 0.55 &&
            componentHeight <= regionHeight * 0.45
          ) {
            validWhiteRegions.add(regionId);
            whiteRegionBounds.set(regionId, {
              x: Math.round(minX / Math.max(regionScale, 0.001)),
              y: Math.round(minY / Math.max(regionScale, 0.001)),
              width: Math.round(componentWidth / Math.max(regionScale, 0.001)),
              height: Math.round(componentHeight / Math.max(regionScale, 0.001)),
            });
          }
          regionId += 1;
        }
      }
      const getWhiteRegionId = (box: { x: number; y: number; width: number; height: number }) => {
        // Không dùng connected-white-region để gộp OCR nữa. Nền trắng của
        // panel thường liên thông với nhiều bong bóng, dễ tạo box khổng lồ.
        // Việc gộp hiện tại chỉ dựa trên khoảng cách/hướng dòng có giới hạn.
        const samples = [
          [box.x + box.width * 0.12, box.y + box.height * 0.12],
          [box.x + box.width * 0.88, box.y + box.height * 0.12],
          [box.x + box.width * 0.12, box.y + box.height * 0.88],
          [box.x + box.width * 0.88, box.y + box.height * 0.88],
          [box.x + box.width * 0.5, box.y + box.height * 0.08],
        ];
        for (const [sourceX, sourceY] of samples) {
          const x = Math.max(0, Math.min(regionWidth - 1, Math.round(sourceX * regionScale)));
          const y = Math.max(0, Math.min(regionHeight - 1, Math.round(sourceY * regionScale)));
          const regionId = whiteRegionLabels[y * regionWidth + x];
          if (validWhiteRegions.has(regionId) && whiteRegionBounds.has(regionId)) return regionId;
        }
        return -1;
      };
      const lensMime = mime as Parameters<LensCore['scanByData']>[1];
      type LensSegment = Awaited<ReturnType<LensCore['scanByData']>>['segments'][number];
      type ScannedLensSegment = LensSegment & {
        sourceLanguage?: string;
        whiteRegionId?: number;
      };
      const inferLensLanguage = (text: string, hint?: string) => {
        if (/[\uac00-\ud7af]/u.test(text)) return 'ko';
        if (/[\u3040-\u30ff]/u.test(text)) return 'ja';
        if (/[\u4e00-\u9fff]/u.test(text)) {
          const normalizedHint = (hint || '').toLowerCase();
          if (normalizedHint.includes('ja') || normalizedHint.includes('jpn')) return 'ja';
          return 'zh';
        }
        if (/[\u0400-\u04ff]/u.test(text)) return 'rus';
        return hint || 'auto';
      };
      const scanLensImage = async (
        bytes: Uint8Array,
        width: number,
        height: number,
        yOffset: number,
        coordinateScaleX = 1,
        coordinateScaleY = 1,
      ) => {
        let chunk: Awaited<ReturnType<LensCore['scanByData']>> | null = null;
        let lastError: unknown = null;
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            chunk = await lens.scanByData(bytes, lensMime, [width, height]);
            break;
          } catch (error) {
            lastError = error;
            if (attempt < 2) {
              await new Promise((resolve) => window.setTimeout(resolve, 500 * (attempt + 1)));
            }
          }
        }
        if (!chunk) {
          console.warn('[GG Lens OCR] bỏ qua chunk sau 3 lần thử:', lastError);
          return null;
        }
        return {
          language: chunk.language,
          segments: chunk.segments.map((segment) => ({
            ...segment,
            sourceLanguage: inferLensLanguage(segment.text, chunk.language),
            boundingBox: {
              ...segment.boundingBox,
              pixelCoords: {
                x: Math.round(segment.boundingBox.pixelCoords.x * coordinateScaleX),
                y: Math.round(segment.boundingBox.pixelCoords.y * coordinateScaleY + yOffset),
                width: Math.round(segment.boundingBox.pixelCoords.width * coordinateScaleX),
                height: Math.round(segment.boundingBox.pixelCoords.height * coordinateScaleY),
              },
            },
          })),
        };
      };
      let segments: ScannedLensSegment[] = [];
      let detectedLanguage = '';
      const cleanGGText = (text: string) =>
        removeRepeatedPhrases(
          text
            .replace(/[Υ]/g, 'Y').replace(/[Μ]/g, 'M').replace(/[Α]/g, 'A')
            .replace(/[Β]/g, 'B').replace(/[Ε]/g, 'E').replace(/[Ο]/g, 'O')
            .replace(/[Ρ]/g, 'P').replace(/[Τ]/g, 'T').replace(/[Χ]/g, 'X')
            .replace(/\u03a5/g, 'Y').replace(/\u039c/g, 'M').replace(/\u0391/g, 'A')
            .replace(/\u0392/g, 'B').replace(/\u0395/g, 'E').replace(/\u039f/g, 'O')
            .replace(/\u03a1/g, 'P').replace(/\u03a4/g, 'T').replace(/\u03a7/g, 'X')
            .replace(/\bYOY(\.\.\.)?/gi, 'YOU$1')
            .replace(/\s+/g, ' ')
            .trim(),
        );
      const groupLensSegments = (rawSegments: ScannedLensSegment[]): GGScanSegment[] => {
        const deduplicatedRawSegments = deduplicateLensSegments(rawSegments);
        const cleaned = deduplicatedRawSegments.map((segment, index) => ({
          index,
          text: cleanGGText(segment.text),
          sourceLanguage: segment.sourceLanguage,
          whiteRegionId: getWhiteRegionId(segment.boundingBox.pixelCoords),
          box: segment.boundingBox.pixelCoords,
        })).sort((a, b) => {
          const yDiff = a.box.y - b.box.y;
          return Math.abs(yDiff) > 12 ? yDiff : b.box.x - a.box.x;
        });
        const getBubbleIndex = (box: { x: number; y: number; width: number; height: number }) => {
          let bestIndex = -1;
          let bestOverlap = 0;
          for (let index = 0; index < detectedBubbleBoxes.length; index += 1) {
            const bubble = detectedBubbleBoxes[index];
            if (bubble.width * bubble.height > sourceWidth * sourceHeight * 0.35) continue;
            const left = Math.max(box.x, bubble.x);
            const top = Math.max(box.y, bubble.y);
            const right = Math.min(box.x + box.width, bubble.x + bubble.width);
            const bottom = Math.min(box.y + box.height, bubble.y + bubble.height);
            const overlap = Math.max(0, right - left) * Math.max(0, bottom - top);
            const overlapRatio = overlap / Math.max(1, box.width * box.height);
            if (overlapRatio > bestOverlap) {
              bestOverlap = overlapRatio;
              bestIndex = index;
            }
          }
          return bestOverlap >= 0.12 ? bestIndex : -1;
        };
        const grouped: GGScanSegment[] = [];
        for (const segment of cleaned) {
          const segmentRight = segment.box.x + segment.box.width;
          const segmentBottom = segment.box.y + segment.box.height;
          const candidate = grouped
            .map((group, index) => ({ group, index }))
            .filter(({ group }) => {
              const groupBubbleIndex = getBubbleIndex(group.box);
              const segmentBubbleIndex = getBubbleIndex(segment.box);
              if (
                groupBubbleIndex >= 0 &&
                segmentBubbleIndex >= 0 &&
                groupBubbleIndex === segmentBubbleIndex
              ) return true;
              const groupWhiteRegionId = group.whiteRegionId ?? -1;
              const segmentWhiteRegionId = segment.whiteRegionId ?? -1;
              if (groupWhiteRegionId >= 0 && segmentWhiteRegionId >= 0) {
                if (groupWhiteRegionId !== segmentWhiteRegionId) return false;
                const regionBounds = whiteRegionBounds.get(groupWhiteRegionId);
                const groupRight = group.box.x + group.box.width;
                const groupBottom = group.box.y + group.box.height;
                const mergedWidth = Math.max(groupRight, segmentRight) - Math.min(group.box.x, segment.box.x);
                const mergedHeight = Math.max(groupBottom, segmentBottom) - Math.min(group.box.y, segment.box.y);
                const verticalGap = Math.max(group.box.y - segmentBottom, segment.box.y - groupBottom, 0);
                const horizontalOverlap = Math.max(0, Math.min(groupRight, segmentRight) - Math.max(group.box.x, segment.box.x));
                const overlapRatio = horizontalOverlap / Math.max(1, Math.min(group.box.width, segment.box.width));
                const centerDistance = Math.abs((group.box.x + group.box.width / 2) - (segment.box.x + segment.box.width / 2));
                const maxGap = Math.max(32, Math.min(80, Math.max(group.box.height, segment.box.height) * 2.2));
                return Boolean(regionBounds) &&
                  mergedWidth <= sourceWidth * 0.55 &&
                  mergedHeight <= sourceHeight * 0.55 &&
                  verticalGap <= maxGap &&
                  (overlapRatio >= 0.05 || centerDistance <= Math.max(120, Math.min(group.box.width, segment.box.width) * 2));
              }
              if (groupWhiteRegionId >= 0 || segmentWhiteRegionId >= 0) return false;

              // Không đo khoảng cách với group.box đã phình ra sau nhiều lần
              // gộp. Chỉ cho nhập khi box mới lân cận trực tiếp một box chữ
              // thật trong group; như vậy cụm không thể vươn tới vùng xa.
              const neighboringBox = (group.textBoxes ?? [group.box]).some((neighbor) => {
                const neighborRight = neighbor.x + neighbor.width;
                const neighborBottom = neighbor.y + neighbor.height;
                const neighborVerticalGap = Math.max(
                  neighbor.y - segmentBottom,
                  segment.box.y - neighborBottom,
                  0,
                );
                const neighborHorizontalOverlap = Math.max(
                  0,
                  Math.min(neighborRight, segmentRight) - Math.max(neighbor.x, segment.box.x),
                );
                const neighborOverlapRatio = neighborHorizontalOverlap / Math.max(
                  1,
                  Math.min(neighbor.width, segment.box.width),
                );
                const neighborCenterDistance = Math.abs(
                  neighbor.x + neighbor.width / 2 - (segment.box.x + segment.box.width / 2),
                );
                const neighborLineHeight = Math.max(neighbor.height, segment.box.height);
                // Các dòng chữ trong một bong bóng có thể cách nhau khá xa,
                // nhất là chữ manga viền/xiên. Giới hạn theo chiều dọc 160px
                // nhưng vẫn bắt buộc cùng cột hoặc gần tâm ngang.
                const neighborMaxGap = Math.max(28, Math.min(80, neighborLineHeight * 2.2));
                return neighborVerticalGap <= neighborMaxGap && (
                  neighborOverlapRatio >= 0.12 ||
                  neighborCenterDistance <= Math.max(48, Math.min(neighbor.width, segment.box.width) * 0.8)
                );
              });
              if (!neighboringBox) return false;

              if (groupBubbleIndex >= 0 || segmentBubbleIndex >= 0) return false;
              const groupRight = group.box.x + group.box.width;
              const groupBottom = group.box.y + group.box.height;
              const horizontalOverlap = Math.max(
                0,
                Math.min(groupRight, segmentRight) - Math.max(group.box.x, segment.box.x),
              );
              const overlapRatio = horizontalOverlap / Math.max(1, Math.min(group.box.width, segment.box.width));
              const groupCenter = group.box.x + group.box.width / 2;
              const segmentCenter = segment.box.x + segment.box.width / 2;
              const centerDistance = Math.abs(groupCenter - segmentCenter);
              const verticalGap = Math.max(group.box.y - segmentBottom, segment.box.y - groupBottom, 0);
              const mergedWidth = Math.max(groupRight, segmentRight) - Math.min(group.box.x, segment.box.x);
              const mergedHeight = Math.max(groupBottom, segmentBottom) - Math.min(group.box.y, segment.box.y);
              const verticalOverlap = Math.max(
                0,
                Math.min(groupBottom, segmentBottom) - Math.max(group.box.y, segment.box.y),
              ) / Math.max(1, Math.min(group.box.height, segment.box.height));
              const horizontalGap = Math.max(
                group.box.x - segmentRight,
                segment.box.x - groupRight,
                0,
              );
              const verticalWriting =
                group.box.height >= group.box.width * 1.8 &&
                segment.box.height >= segment.box.width * 1.8;
              const lineHeight = Math.max(group.box.height, segment.box.height);
              const maxLineGap = Math.max(28, Math.min(80, lineHeight * 2.2));
              const maxClusterHeight = Math.max(220, Math.min(620, sourceHeight * 0.28));

              // Nhóm từ/cụm nằm trên cùng một dòng ngang (như tiêu đề chap, tên tác giả)
              const sameHorizontalLine =
                verticalOverlap >= 0.45 &&
                horizontalGap <= Math.max(35, lineHeight * 2.5) &&
                mergedWidth <= sourceWidth * 0.95;
              if (sameHorizontalLine) return true;

              // Nhóm ký tự trong cùng một cột dọc (cho tiếng Nhật/Hán)
              const sameVerticalColumn =
                horizontalOverlap >= 0.45 &&
                verticalGap <= Math.max(30, lineHeight * 1.5) &&
                mergedHeight <= maxClusterHeight;
              if (sameVerticalColumn) return true;

              if (
                verticalWriting &&
                verticalOverlap >= 0.25 &&
                horizontalGap <= Math.max(24, Math.min(group.box.width, segment.box.width) * 1.8) &&
                mergedWidth <= sourceWidth * 0.6
              ) return true;
              return verticalGap <= maxLineGap &&
                mergedHeight <= maxClusterHeight &&
                mergedWidth <= Math.max(group.box.width, segment.box.width) * 2.2 &&
                (overlapRatio >= 0.12 || centerDistance <= Math.max(48, Math.min(group.box.width, segment.box.width) * 0.8));
            })
            .sort((a, b) => {
              const lastA = a.group.textBoxes?.[a.group.textBoxes.length - 1] ?? a.group.box;
              const lastB = b.group.textBoxes?.[b.group.textBoxes.length - 1] ?? b.group.box;
              const gapA = Math.max(0, segment.box.y - (lastA.y + lastA.height));
              const gapB = Math.max(0, segment.box.y - (lastB.y + lastB.height));
              return gapA - gapB || Math.abs((lastA.x + lastA.width / 2) - (segment.box.x + segment.box.width / 2)) - Math.abs((lastB.x + lastB.width / 2) - (segment.box.x + segment.box.width / 2));
            })[0];
          if (!candidate) {
            grouped.push({ text: segment.text, sourceLanguage: segment.sourceLanguage, whiteRegionId: segment.whiteRegionId, box: segment.box, textBox: segment.box, textBoxes: [segment.box], source_indices: [segment.index] });
            continue;
          }
          const group = candidate.group;
          const left = Math.min(group.box.x, segment.box.x);
          const top = Math.min(group.box.y, segment.box.y);
          const right = Math.max(group.box.x + group.box.width, segmentRight);
          const bottom = Math.max(group.box.y + group.box.height, segmentBottom);

          // Kiểm tra xem dòng này có bị trùng lặp với text hoặc bounding box đã có trong group không
          const normSeg = segment.text.trim().toLowerCase();
          const normGrp = group.text.trim().toLowerCase();
          const isDuplicateLine =
            normGrp.includes(normSeg) ||
            (group.textBoxes ?? []).some((b) => {
              const interW = Math.max(0, Math.min(b.x + b.width, segmentRight) - Math.max(b.x, segment.box.x));
              const interH = Math.max(0, Math.min(b.y + b.height, segmentBottom) - Math.max(b.y, segment.box.y));
              const minA = Math.min(b.width * b.height, segment.box.width * segment.box.height);
              return minA > 0 && (interW * interH) / minA > 0.45;
            });

          if (!isDuplicateLine) {
            if (segment.box.x < group.box.x && Math.abs(segment.box.y - group.box.y) < 15) {
              group.text = `${segment.text} ${group.text}`;
            } else {
              group.text = /-$/.test(group.text) ? `${group.text.slice(0, -1)}${segment.text}` : `${group.text} ${segment.text}`;
            }
            group.text = removeRepeatedPhrases(cleanGGText(group.text));
          }
          if (group.sourceLanguage !== segment.sourceLanguage) group.sourceLanguage = undefined;
          if (group.whiteRegionId !== segment.whiteRegionId) group.whiteRegionId = undefined;
          group.box = { x: left, y: top, width: right - left, height: bottom - top };
          group.textBox = group.box;
          group.textBoxes = [...(group.textBoxes ?? []), segment.box];
          group.source_indices.push(segment.index);
        }

        // Hợp nhất các cụm (group) bị đè lên nhau đáng kể (IoU hoặc overlap lớn)
        for (let i = 0; i < grouped.length; i++) {
          for (let j = i + 1; j < grouped.length; j++) {
            const g1 = grouped[i];
            const g2 = grouped[j];
            const interW = Math.max(0, Math.min(g1.box.x + g1.box.width, g2.box.x + g2.box.width) - Math.max(g1.box.x, g2.box.x));
            const interH = Math.max(0, Math.min(g1.box.y + g1.box.height, g2.box.y + g2.box.height) - Math.max(g1.box.y, g2.box.y));
            const minA = Math.min(g1.box.width * g1.box.height, g2.box.width * g2.box.height);
            if (minA > 0 && (interW * interH) / minA > 0.35) {
              const combinedText = removeRepeatedPhrases(
                g1.box.y < g2.box.y || (Math.abs(g1.box.y - g2.box.y) <= 12 && g1.box.x < g2.box.x)
                  ? `${g1.text} ${g2.text}`
                  : `${g2.text} ${g1.text}`
              );
              const minX = Math.min(g1.box.x, g2.box.x);
              const minY = Math.min(g1.box.y, g2.box.y);
              const maxR = Math.max(g1.box.x + g1.box.width, g2.box.x + g2.box.width);
              const maxB = Math.max(g1.box.y + g1.box.height, g2.box.y + g2.box.height);
              g1.box = { x: minX, y: minY, width: maxR - minX, height: maxB - minY };
              g1.textBox = g1.box;
              g1.textBoxes = [...(g1.textBoxes ?? []), ...(g2.textBoxes ?? [])];
              g1.text = combinedText;
              g1.source_indices = [...g1.source_indices, ...g2.source_indices];
              grouped.splice(j, 1);
              j--;
            }
          }
        }

        return grouped.filter((segment) => segment.text.trim().length >= 2 && /[\p{L}\p{N}]/u.test(segment.text));
      };
      const applyBubbleBoxes = (input: GGScanSegment[]): GGScanSegment[] => {
        if (detectedBubbleBoxes.length === 0) return input;
        const imageArea = Math.max(1, sourceWidth * sourceHeight);
        const mapped = input.map((segment) => {
          const bubble = detectedBubbleBoxes
            .filter((candidate) =>
              (() => {
                const left = Math.max(segment.box.x, candidate.x);
                const top = Math.max(segment.box.y, candidate.y);
                const right = Math.min(segment.box.x + segment.box.width, candidate.x + candidate.width);
                const bottom = Math.min(segment.box.y + segment.box.height, candidate.y + candidate.height);
                const overlap = Math.max(0, right - left) * Math.max(0, bottom - top);
                return overlap / Math.max(1, segment.box.width * segment.box.height) >= 0.12;
              })() &&
              candidate.width * candidate.height <= imageArea * 0.35,
            )
            .sort((a, b) => a.width * a.height - b.width * b.height)[0];
          if (!bubble) return segment;
          return {
            ...segment,
            bubbleDetected: true,
            bubblePoints: bubble.points,
            // Bong bóng chỉ dùng để gom các đoạn cùng câu. Overlay vẫn phải
            // bám theo bbox chữ OCR, không được phủ toàn bộ bong bóng.
          };
        });
        const merged = new Map<string, GGScanSegment>();
        for (const segment of mapped) {
          if (!segment.bubbleDetected || !segment.bubblePoints?.length) {
            merged.set(`${segment.text}|${segment.box.x}|${segment.box.y}`, segment);
            continue;
          }
          const key = `${segment.box.x}|${segment.box.y}|${segment.box.width}|${segment.box.height}`;
          const previous = merged.get(key);
          if (!previous) {
            merged.set(key, segment);
            continue;
          }
          previous.text = `${previous.text} ${segment.text}`.replace(/\s+/g, ' ').trim();
          previous.textBoxes = [...(previous.textBoxes ?? []), ...(segment.textBoxes ?? [segment.textBox ?? segment.box])];
          previous.source_indices = [...previous.source_indices, ...segment.source_indices];
          const left = Math.min(previous.box.x, segment.box.x);
          const top = Math.min(previous.box.y, segment.box.y);
          const right = Math.max(previous.box.x + previous.box.width, segment.box.x + segment.box.width);
          const bottom = Math.max(previous.box.y + previous.box.height, segment.box.y + segment.box.height);
          previous.box = { x: left, y: top, width: right - left, height: bottom - top };
          previous.textBox = previous.box;
        }
        return [...merged.values()];
      };
      // Giữ quy tắc khoảng cách theo cỡ chữ. Dòng lệch tâm hoặc cách xa hơn chỉ
      // nhập vào nhóm khi ảnh gốc cho thấy cả hai dòng ở cùng một vùng khép kín.
      const groupLensSegmentsStrict = (rawSegments: ScannedLensSegment[]): GGScanSegment[] => {
        const cleaned = deduplicateLensSegments(rawSegments)
          .map((segment, index) => ({
            index,
            text: cleanGGText(segment.text),
            sourceLanguage: segment.sourceLanguage,
            box: segment.boundingBox.pixelCoords,
          }))
          .filter((segment) => segment.text.length > 0)
          .sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
        const groups: GGScanSegment[] = [];

        for (const segment of cleaned) {
          const right = segment.box.x + segment.box.width;
          const bottom = segment.box.y + segment.box.height;
          const center = segment.box.x + segment.box.width / 2;
          const candidate = groups
            .map((group) => {
              const previous = group.textBoxes?.[group.textBoxes.length - 1] ?? group.box;
              const previousRight = previous.x + previous.width;
              const previousBottom = previous.y + previous.height;
              const gap = segment.box.y >= previous.y
                ? Math.max(0, segment.box.y - previousBottom)
                : Number.POSITIVE_INFINITY;
              const overlap = Math.max(
                0,
                Math.min(previousRight, right) - Math.max(previous.x, segment.box.x),
              );
              const centerDistance = Math.abs(previous.x + previous.width / 2 - center);
              const horizontalGap = Math.max(
                previous.x - right,
                segment.box.x - previousRight,
                0,
              );
              const mergedWidth = Math.max(previousRight, right) - Math.min(previous.x, segment.box.x);
              const maxSourceWidth = Math.max(previous.width, segment.box.width);
              // Khoảng cách dòng tính theo cỡ chữ, không theo số điểm ảnh cố định: ảnh rộng
              // ~2000px (truyện 4 khung) có dòng cao ~40px cách nhau ~30–38px, ngưỡng cũ 28px
              // làm mỗi dòng thành một ô dịch riêng, đè lên nhau. Dùng dòng thấp hơn để khung
              // đã gộp 2 dòng của Lens không nới ngưỡng; chặn trên theo bề rộng trang.
              const maxGap = Math.max(
                8,
                Math.min(sourceWidth * 0.03, Math.min(previous.height, segment.box.height) * 1.1),
              );
              const sameVerticalBubble =
                gap <= maxGap &&
                mergedWidth <= maxSourceWidth * 1.35 &&
                (overlap > 0 || (
                  horizontalGap <= 16 &&
                  centerDistance <= Math.max(18, Math.min(previous.width, segment.box.width) * 0.6)
                ));
              if (sameVerticalBubble) return { group, gap, centerDistance, closed: false };
              if (segment.box.y < previousBottom || gap > maxGap * 2 ||
                  mergedWidth > maxSourceWidth * 2 || horizontalGap > maxGap ||
                  (group.sourceLanguage && segment.sourceLanguage && group.sourceLanguage !== segment.sourceLanguage)) return null;
              return sharesClosedBubble(image, sourceWidth, sourceHeight, previous, segment.box)
                ? { group, gap, centerDistance, closed: true }
                : null;
            })
            .filter((item): item is { group: GGScanSegment; gap: number; centerDistance: number; closed: boolean } => Boolean(item))
            .sort((a, b) => a.gap - b.gap || a.centerDistance - b.centerDistance)[0];

          if (!candidate) {
            groups.push({
              text: segment.text,
              sourceLanguage: segment.sourceLanguage,
              box: segment.box,
              textBox: segment.box,
              textBoxes: [segment.box],
              source_indices: [segment.index],
            });
            continue;
          }

          const group = candidate.group;
          const duplicate = (group.textBoxes ?? []).some((box) => {
            const overlapWidth = Math.max(0, Math.min(box.x + box.width, right) - Math.max(box.x, segment.box.x));
            const overlapHeight = Math.max(0, Math.min(box.y + box.height, bottom) - Math.max(box.y, segment.box.y));
            return overlapWidth * overlapHeight >= Math.min(box.width * box.height, segment.box.width * segment.box.height) * 0.45;
          });
          if (duplicate) continue;

          if (candidate.closed) {
            group.blockStarts = [...(group.blockStarts ?? []), { box: group.textBoxes?.length ?? 1, char: group.text.length + 1 }];
          }
          group.text = removeRepeatedPhrases(
            /-$/.test(group.text) ? `${group.text.slice(0, -1)}${segment.text}` : `${group.text} ${segment.text}`,
          );
          group.textBoxes = [...(group.textBoxes ?? []), segment.box];
          group.source_indices.push(segment.index);
          const left = Math.min(group.box.x, segment.box.x);
          const top = Math.min(group.box.y, segment.box.y);
          const groupRight = Math.max(group.box.x + group.box.width, right);
          const groupBottom = Math.max(group.box.y + group.box.height, bottom);
          group.box = { x: left, y: top, width: groupRight - left, height: groupBottom - top };
          group.textBox = group.box;
          if (group.sourceLanguage !== segment.sourceLanguage) group.sourceLanguage = undefined;
        }

        return groups.filter((group) => group.text.trim().length >= 2 && /[\p{L}\p{N}]/u.test(group.text));
      };

      const translatedDuringScanKeys = new Set<string>();
      // Khi bật dịch tự động, luôn chạy theo chunk để OCR xong chunk nào
      // thì dịch/ghi đè chunk đó. Ảnh nhỏ chỉ có một chunk nên không đổi
      // kết quả, còn ảnh dài không phải chờ quét toàn bộ trang.
      const useChunkedScan: boolean = false;
      if (useChunkedScan && (translateDuringScan || sourceHeight > 1000 || sourceWidth > 1000)) {
        const scale = Math.min(1, 1000 / sourceWidth);
        const chunkHeight = Math.max(200, Math.floor(1000 / scale));
        // 40px không đủ để giữ nguyên một bong bóng khi đường cắt rơi vào
        // giữa các dòng. Chừa vùng chồng lấn lớn hơn để một bong bóng được
        // OCR trọn vẹn trong ít nhất một chunk, tránh dịch thành hai overlay.
        const overlap = Math.min(240, Math.max(160, Math.floor(chunkHeight * 0.2)));
        const chunkStep = Math.max(1, chunkHeight - overlap);
        const totalChunks = Math.ceil(Math.max(1, sourceHeight - overlap) / chunkStep);
        let chunkNumber = 0;
        for (let y = 0; y < sourceHeight; y += Math.max(1, chunkHeight - overlap)) {
          chunkNumber += 1;
          setOcrText(`GG Lens: đang quét đoạn ${chunkNumber}/${totalChunks}...`);
          const height = Math.min(chunkHeight, sourceHeight - y);
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(sourceWidth * scale));
          canvas.height = Math.max(1, Math.round(height * scale));
          canvas.getContext('2d')?.drawImage(image, 0, y, sourceWidth, height, 0, 0, canvas.width, canvas.height);
          const chunkBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
          if (!chunkBlob) continue;
          const chunkResult = await scanLensImage(
            new Uint8Array(await chunkBlob.arrayBuffer()),
            canvas.width,
            canvas.height,
            y,
            sourceWidth / canvas.width,
            height / canvas.height,
          );
          if (!chunkResult) continue;
          segments.push(...chunkResult.segments);
          if (!detectedLanguage) detectedLanguage = chunkResult.language;
          if (y + height >= sourceHeight) break;
        }
      } else {
        const single = await scanLensImage(data, sourceWidth, sourceHeight, 0);
        if (!single) {
          if (!isCancelled()) setOcrText('GG Lens chưa quét được trang này.');
          return;
        }
        segments = single.segments;
        detectedLanguage = single.language;
      }
      if (isCancelled()) return;
      const artwork = classifyPageArtwork(
        segments.map((segment) => ({ text: segment.text, box: segment.boundingBox.pixelCoords })),
        image, sourceWidth, sourceHeight,
      );
      if (artwork.skip) {
        console.info('[Readora lọc trang]', artwork.skip, scanImage.id);
        setOcrText(artwork.skip === 'ghi-cong'
          ? 'Trang ghi công được giữ nguyên.'
          : 'Trang quảng cáo được giữ nguyên.');
        if (translateDuringScan && isPageCacheable(scanImage.url)) {
          saveCachedPage(scanImage.url, targetLanguage, { width: sourceWidth, height: sourceHeight }, [], series);
        }
        return [];
      }
      if (artwork.hasCreditBlock || artwork.hasReprintLayout) {
        // Trang có cả lời thoại: chỉ giữ nguyên nhãn ghi công hoặc quảng cáo đủ rõ.
        segments = segments.filter(({ text }) =>
          !(artwork.hasCreditBlock && isCreditLabel(text)) &&
          !(artwork.hasReprintLayout && isBookPromotionLabel(text)));
      }
      const result = { language: detectedLanguage, segments };
      const cleanedSegments = result.segments.map((segment, index) => ({
        index,
        text: cleanGGText(segment.text),
        box: segment.boundingBox.pixelCoords,
        textBox: segment.boundingBox.pixelCoords,
        textBoxes: [segment.boundingBox.pixelCoords],
      })).sort((a, b) => {
        const yDiff = a.box.y - b.box.y;
        return Math.abs(yDiff) > 12 ? yDiff : b.box.x - a.box.x;
      });
      const groupedSegments: Array<{ text: string; box: typeof cleanedSegments[number]['box']; textBox: typeof cleanedSegments[number]['box']; textBoxes: Array<typeof cleanedSegments[number]['box']>; source_indices: number[] }> = [];
      for (const segment of cleanedSegments) {
        if (isCancelled()) return;
        const segmentRight = segment.box.x + segment.box.width;
        const segmentBottom = segment.box.y + segment.box.height;
        const candidate = groupedSegments
          .map((group, index) => ({ group, index }))
          .filter(({ group }) => {
            const groupRight = group.box.x + group.box.width;
            const groupBottom = group.box.y + group.box.height;
            const overlapWidth = Math.max(0, Math.min(groupRight, segmentRight) - Math.max(group.box.x, segment.box.x));
            const overlapRatio = overlapWidth / Math.max(1, Math.min(group.box.width, segment.box.width));
            const centerDistance = Math.abs((group.box.x + group.box.width / 2) - (segment.box.x + segment.box.width / 2));
            const verticalGap = Math.max(group.box.y - segmentBottom, segment.box.y - groupBottom, 0);
            return verticalGap <= Math.max(70, segment.box.height * 4) && (overlapRatio >= 0.15 || centerDistance <= Math.max(80, group.box.width * 0.35));
          })
          .sort((a, b) => Math.abs(a.group.box.x - segment.box.x) - Math.abs(b.group.box.x - segment.box.x))[0];
        if (candidate) {
          const group = candidate.group;
          const groupRight = group.box.x + group.box.width;
          const groupBottom = group.box.y + group.box.height;
          const left = Math.min(group.box.x, segment.box.x);
          const top = Math.min(group.box.y, segment.box.y);
          const right = Math.max(groupRight, segmentRight);
          const bottom = Math.max(groupBottom, segmentBottom);
          group.text = /-$/.test(group.text) ? `${group.text.slice(0, -1)}${segment.text}` : `${group.text} ${segment.text}`;
          group.text = group.text.replace(/\s+/g, ' ').trim();
          group.box = { x: left, y: top, width: right - left, height: bottom - top };
          group.textBox = group.box;
          group.textBoxes.push(segment.textBox);
          group.source_indices.push(segment.index);
        } else {
          groupedSegments.push({ text: segment.text, box: segment.box, textBox: segment.textBox, textBoxes: [segment.textBox], source_indices: [segment.index] });
        }
      }
      // Dùng cùng thuật toán nhóm có kiểm tra bong bóng cho cả ảnh nhỏ.
      // Logic nhóm cũ có thể gom toàn bộ trang thành một vùng khổng lồ.
      // Dịch theo từng bong bóng hoàn chỉnh, không dịch từng segment OCR.
      // Gom các dòng lân cận theo strict grouping rồi gán vào speech bubble.
      // Giữ bộ gom này để tránh nuốt nhầm text giữa các panel/bong bóng.
      const scanSegments = applyBubbleBoxes(groupLensSegmentsStrict(result.segments)).filter(
        (segment) =>
          segment.text.trim().length >= 2 &&
          /[\p{L}\p{N}]/u.test(segment.text),
      );
      if (isCancelled()) return;
      setPendingGGSegments((previous) => ({ ...previous, [scanImage.id]: scanSegments }));
      if (translateDuringScan && scanSegments.length > 0) {
        const outcome = await translateGGResults(scanSegments, scanImage, image, series);
        // Danh sách rỗng chỉ lưu khi đã nhận diện chắc trang ghi công/quảng cáo.
        if (outcome?.cacheable && outcome.failed === 0 && outcome.overlays.length > 0 && !isCancelled() && isPageCacheable(scanImage.url)) {
          saveCachedPage(scanImage.url, targetLanguage, { width: sourceWidth, height: sourceHeight }, outcome.overlays, series, outcome.signed);
        }
      }
      console.info('[GG Lens OCR] scan-only result saved:', scanSegments.length);
      setOcrText(translateDuringScan
        ? `GG Lens xong: đã quét và dịch ${scanSegments.length} vùng trong ${Math.round(performance.now() - started)}ms.`
        : `GG Lens xong: đã quét ${scanSegments.length} vùng trong ${Math.round(performance.now() - started)}ms. Bấm Dịch để dịch.`);
      return translateDuringScan ? [] : scanSegments;

      const translatedSegments = await Promise.all(
        groupedSegments
          .filter((segment) => segment.text.trim().length >= 2)
          .map(async (segment) => ({
            ...segment,
            translatedText: await translateText(
              segment.text,
              targetLanguage,
              sourceLanguage,
              undefined,
            "google",
              { googleWebOnly: true },
            ),
          })),
      );
      const nextOverlays: TranslationOverlay[] = translatedSegments.map((segment) => ({
        id: createOverlayId(scanImage.id, {
          x: segment.box.x,
          y: segment.box.y,
          width: segment.box.width,
          height: segment.box.height,
        }),
        x: segment.box.x,
        y: segment.box.y,
        width: segment.box.width,
        height: segment.box.height,
        ocrText: segment.text,
        sentenceText: segment.text,
        translatedText: segment.translatedText,
      }));
      setOverlaysByImage((previous) => ({
        ...previous,
        [scanImage.id]: [...(previous[scanImage.id] ?? []), ...nextOverlays],
      }));
      setActiveOverlayId(null);
      setEditorSentence('');
      setEditorTranslation('');
      console.group(`[GG Lens OCR] ${scanImage.id}`);
      console.info('language:', result.language, 'elapsed_ms:', Math.round(performance.now() - started), 'segments:', groupedSegments.length);
      console.table(groupedSegments.map((segment) => ({
        text: segment.text,
        source_indices: segment.source_indices.join(','),
        bbox: JSON.stringify(segment.box),
      })));
      console.groupEnd();
      setOcrText(`GG Lens xong: đã dịch và ghi đè ${nextOverlays.length} vùng trong ${Math.round(performance.now() - started)}ms.`);
    } catch (error) {
      console.error('[GG Lens OCR] failed:', error);
      setOcrText(`GG Lens thất bại: ${error instanceof Error ? error.message : 'lỗi không xác định'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Background scan dùng ảnh phụ nhưng không được làm thay đổi ảnh người dùng đang xem.
  // Khôi phục imageRef trước khi chuyển sang hàm dịch kế tiếp.
  const translateGGResults = async (
    segmentsOverride?: GGScanSegment[],
    targetImage?: UploadedImage,
    targetElement?: HTMLImageElement,
    series = getReaderSeries(),
  ) => {
    trackEvent('image_translation_start');
    await waitForSeriesTitles(series);
    const translationRunId = scanCancellationRef.current;
    const isCancelled = () => scanCancellationRef.current !== translationRunId;
    const translateImage = targetImage ?? currentImage;
    const isTranslatableBubble = (text: string) => {
      const value = text.trim();
      const lettersAndNumbers = value.replace(/[^\p{L}\p{N}]/gu, '');
      // OCR thường tạo ra nhãn/mảnh nhiễu như "(SU)". Không gửi chúng lên
      // Google vì chúng không phải câu thoại và thường khiến API trả 502.
      if (lettersAndNumbers.length < 3 || /^\([^)]{1,6}\)$/u.test(value)) return false;
      if (/^(?:TL|SL)\s*:/iu.test(value) || /_$/.test(value)) return false;
      return true;
    };
    if (!translateImage || isCancelled()) return;
    const allSegments = (segmentsOverride ?? pendingGGSegments[translateImage.id] ?? []).filter(
      (segment) => /[\p{L}\p{N}]/u.test(segment.text) && isTranslatableBubble(segment.text),
    );
    // Chữ Latin trong chương tiếng Nhật/Hàn/Georgia... thường là logo, credit, tên web
    // hoặc OCR đọc nhầm hình vẽ: không gửi đi dịch, không phủ ô che mất hình.
    const latinFiltered = allSegments.filter(
      (segment) => !isLatinTextInNonLatinChapter(segment.text, segment.sourceLanguage || sourceLanguage),
    );
    if (allSegments.length > latinFiltered.length) {
      console.info('[GG Lens translation] bỏ qua vùng chữ Latin (logo/credit):',
        allSegments.filter((segment) => !latinFiltered.includes(segment)).map((segment) => segment.text));
    }
    // Đợt 5I-1: chỉ dịch lời thoại — bỏ chữ hiệu ứng, chữ vẽ còn sót, quảng cáo/credit.
    const segments = (() => {
      const sourceImage = targetElement ?? imageRef.current;
      const width = targetElement?.naturalWidth || imageRef.current?.naturalWidth || imageSize.width;
      const height = targetElement?.naturalHeight || imageRef.current?.naturalHeight || imageSize.height;
      const context = buildNonDialogueContext(latinFiltered, sourceImage ?? null, width, height);
      const skipped: Array<{ text: string; reason: string }> = [];
      const suspects: Array<Record<string, unknown>> = [];
      const kept = latinFiltered.filter((segment) => {
        const explain: NonDialogueExplain = {};
        const reason = isPreservedSkillName(segment.text, series ?? null)
          ? 'ten-chieu'
          : isSeriesTitleText(segment.text, series ?? null)
            ? 'ten-truyen'
            : classifyNonDialogue(segment, context, explain);
        if (reason) skipped.push({ text: segment.text, reason });
        else if (explain.strength || explain.big) suspects.push({ text: segment.text, ...explain });
        return !reason;
      });
      if (skipped.length) console.info('[Readora lọc thoại] bỏ qua:', JSON.stringify(skipped));
      if (suspects.length && process.env.NODE_ENV !== 'production') {
        console.info('[Readora lọc thoại] giữ lại (nghi):', JSON.stringify(suspects), 'thường:', Math.round(context.typicalThickness), 'rộng:', width);
      }
      return kept;
    })();
    if (allSegments.length > 0 && segments.length === 0) {
      setOcrText('Trang này chỉ có logo/credit, không cần dịch.');
      return { overlays: [] as TranslationOverlay[], failed: 0 };
    }
    if (segments.length === 0) {
      setOcrText('Chưa có kết quả GG Lens. Hãy bấm GG Lens trước.');
      return;
    }

    const started = performance.now();
    let translatedCount = 0;
    let failedCount = 0;
    // Các ô dịch tạo được trong lần này, để lưu cache cả trang (đợt 4B).
    const createdOverlays: TranslationOverlay[] = [];
    const translationAudit: Array<Record<string, unknown>> = [];
    try {
      setIsProcessing(true);
      setOcrText(`Đang dịch ${segments.length} vùng chữ...`);
      const imageWidth = targetElement?.naturalWidth || imageRef.current?.naturalWidth || imageSize.width;
      const imageHeight = targetElement?.naturalHeight || imageRef.current?.naturalHeight || imageSize.height;
      const prefetched = await prefetchPageTranslations(
        segments.map(({ text, sourceLanguage: detected, box }) => ({
          text, source: detected || sourceLanguage,
          position: { x: (box.x + box.width / 2) / imageWidth, y: (box.y + box.height / 2) / imageHeight },
        })),
        targetLanguage,
        getReadoraRequestHeaders(createReadoraJobId()),
        translateImage.url.startsWith('blob:') || translateImage.url.startsWith('data:') ? '' : translateImage.url,
        series,
      );
      if (isCancelled()) return;
      const translationConcurrency = 3;
      for (let batchStart = 0; batchStart < segments.length; batchStart += translationConcurrency) {
        if (isCancelled()) return;
        const batch = segments.slice(batchStart, batchStart + translationConcurrency);
        await Promise.all(batch.map(async (segment, batchOffset) => {
        const index = batchStart + batchOffset;
        const sourceLanguageForSegment = segment.sourceLanguage || sourceLanguage;
        console.info('[GG Lens translation] sending bubble', {
          page: translateImage.id,
          bubble: `${index + 1}/${segments.length}`,
          sourceLanguage: sourceLanguageForSegment,
          targetLanguage,
          text: segment.text,
          box: segment.box,
          textBoxes: segment.textBoxes,
          bubbleDetected: segment.bubbleDetected,
        });
        setOcrText(
          `Đang dịch vùng ${index + 1}/${segments.length} — đã ghi đè ${translatedCount} vùng...`,
        );

        try {
          const rawTranslation = prefetched.lookup(index) ?? await translateText(
            segment.text,
            targetLanguage,
            sourceLanguageForSegment,
            undefined,
            "google",
            { googleWebOnly: true, imageTranslation: true },
          );
          const fullTranslation = targetLanguage === 'vi' ? normalizeDialogueQuotes(rawTranslation) : rawTranslation;
          if (isUntranslated(segment.text, fullTranslation, targetLanguage)) {
            // Google trả lại nguyên văn hoặc chỉ phiên âm (tên riêng, logo): giữ chữ gốc.
            translationAudit.push({
              page: translateImage.id,
              bubble: `${index + 1}/${segments.length}`,
              sourceText: segment.text,
              translatedText: fullTranslation,
              status: 'skipped-untranslated',
            });
            return;
          }
          const wholeSegment = segment;
          const steppedBlocks = splitSteppedBlocks(wholeSegment);
          const steppedTexts = steppedBlocks && splitTranslationByRatio(fullTranslation, steppedBlocks.map((block) => block.sourceChars));
          const pieces = steppedBlocks && steppedTexts
            ? steppedBlocks.map((block, part) => {
              const box = unionRect(block.boxes);
              return { segment: { ...wholeSegment, box, textBox: box, textBoxes: block.boxes, blockStarts: undefined }, translatedText: steppedTexts[part] };
            })
            : [{ segment: wholeSegment, translatedText: fullTranslation }];
          if (pieces.length > 1 && process.env.NODE_ENV !== 'production') {
            console.info('[Readora khung bậc thang]', JSON.stringify(pieces.map((piece) => piece.translatedText)));
          }
          // Một mã cho cả câu (createOverlayId là UUID ngẫu nhiên: phải tạo trước vòng lặp).
          const splitGroup = pieces.length > 1 ? createOverlayId(translateImage.id, wholeSegment.box) : undefined;
          for (const piece of pieces) {
          const { segment, translatedText } = piece;
          const sourceWidth =targetElement?.naturalWidth || imageRef.current?.naturalWidth || imageSize.width;
          const sourceHeight = targetElement?.naturalHeight || imageRef.current?.naturalHeight || imageSize.height;
          // Dùng union nhỏ nhất của các bbox chữ OCR gốc. `segment.textBox`
          // có thể là box đã gom theo bong bóng và cao hơn vùng chữ thực tế.
          const sourceTextBoxes = segment.textBoxes?.length
            ? segment.textBoxes
            : [segment.textBox ?? segment.box];
          const textBox = sourceTextBoxes.reduce(
            (bounds, box) => {
              const right = box.x + box.width;
              const bottom = box.y + box.height;
              const nextRight = Math.max(bounds.x + bounds.width, right);
              const nextBottom = Math.max(bounds.y + bounds.height, bottom);
              const nextX = Math.min(bounds.x, box.x);
              const nextY = Math.min(bounds.y, box.y);
              return {
                x: nextX,
                y: nextY,
                width: nextRight - nextX,
                height: nextBottom - nextY,
              };
            },
            { ...sourceTextBoxes[0] },
          );
          const textX = Math.max(0, Math.round(textBox.x));
          const textY = Math.max(0, Math.round(textBox.y));
          const expandedBox = {
            x: textX,
            y: textY,
            width: Math.max(1, Math.min(Math.round(textBox.width), sourceWidth - textX)),
            height: Math.max(1, Math.min(Math.round(textBox.height), sourceHeight - textY)),
          };
          const hasOpaqueWhiteBackground = (() => {
            const sourceImage = targetElement ?? imageRef.current;
            if (!sourceImage || expandedBox.width <= 0 || expandedBox.height <= 0) return false;
            const probe = document.createElement('canvas');
            probe.width = 24;
            probe.height = 24;
            const context = probe.getContext('2d', { willReadFrequently: true });
            if (!context) return false;
            context.drawImage(
              sourceImage,
              expandedBox.x,
              expandedBox.y,
              expandedBox.width,
              expandedBox.height,
              0,
              0,
              probe.width,
              probe.height,
            );
            const pixels = context.getImageData(0, 0, probe.width, probe.height).data;
            let bright = 0;
            let brightBorder = 0;
            let borderPixels = 0;
            for (let pixel = 0; pixel < pixels.length; pixel += 4) {
              const index = pixel / 4;
              const x = index % probe.width;
              const y = Math.floor(index / probe.width);
              const isBright = pixels[pixel] > 220 && pixels[pixel + 1] > 220 && pixels[pixel + 2] > 220;
              if (isBright) bright += 1;
              if (x <= 2 || y <= 2 || x >= probe.width - 3 || y >= probe.height - 3) {
                borderPixels += 1;
                if (isBright) brightBorder += 1;
              }
            }
            // Chữ đen nằm trong bbox không được làm nền trắng bị loại bỏ.
            // Quyết định dựa chủ yếu vào viền quanh vùng chữ.
            return bright / (probe.width * probe.height) >= 0.55 &&
              brightBorder / Math.max(1, borderPixels) >= 0.62;
          })();
          const backgroundTone: 'light' | 'dark' = (() => {
            const sourceImage = targetElement ?? imageRef.current;
            if (!sourceImage || expandedBox.width <= 0 || expandedBox.height <= 0) return 'light';
            const probe = document.createElement('canvas');
            probe.width = 16;
            probe.height = 16;
            const context = probe.getContext('2d', { willReadFrequently: true });
            if (!context) return 'light';
            context.drawImage(sourceImage, expandedBox.x, expandedBox.y, expandedBox.width, expandedBox.height, 0, 0, probe.width, probe.height);
            const pixels = context.getImageData(0, 0, probe.width, probe.height).data;
            let luminance = 0;
            for (let pixel = 0; pixel < pixels.length; pixel += 4) {
              luminance += (pixels[pixel] + pixels[pixel + 1] + pixels[pixel + 2]) / 3;
            }
            return luminance / (probe.width * probe.height) < 115 ? 'dark' : 'light';
          })();
          const nextOverlay: TranslationOverlay = {
            id: createOverlayId(translateImage.id, expandedBox),
            x: expandedBox.x,
            y: expandedBox.y,
            width: expandedBox.width,
            height: expandedBox.height,
            ocrText: segment.text,
            sentenceText: segment.text,
            translatedText,
            transparentBackground: true,
            opaqueBackground: hasOpaqueWhiteBackground,
            backgroundTone,
            ...(() => {
              const sourceImage = targetElement ?? imageRef.current;
              if (!sourceImage) return {};
              const colors = sampleOverlayColors(sourceImage, expandedBox, sourceWidth, sourceHeight) ?? {};
              // Chỉ vá các nét nhận diện được. Nếu không tách được nét, giữ ảnh và dùng chữ có viền.
              // Tìm vùng an toàn trong bong bóng. Nếu thiếu căn cứ, chỉ xếp trong khung chữ gốc.
              const bubbleBox = findBubbleInterior(
                sourceImage, segment.textBox ?? segment.box, sourceWidth, sourceHeight, translatedText,
                [
                  ...segments.filter((other) => other !== wholeSegment).map((other) => other.textBox ?? other.box),
                  ...pieces.filter((other) => other !== piece).map((other) => other.segment.box),
                ],
                segment.textBoxes,
              );
              // Chỉ vá các nét nhận diện được (Đợt 10E: trong bong bóng khép kín thì xóa sạch vùng chữ).
              const patch = eraseTextPatch(sourceImage, expandedBox, sourceWidth, sourceHeight, segment.textBoxes, bubbleBox);
              if (patch?.method && process.env.NODE_ENV !== 'production') {
                console.info('[Readora xóa chữ]', JSON.stringify({ text: segment.text.slice(0, 40), method: patch.method }));
              }
              // Đợt 8D: cỡ và độ dày nét chữ gốc để chữ dịch giống bản gốc.
              const sourceStyle = measureSourceText(sourceImage, segment.textBoxes, sourceWidth, sourceHeight);
              return { ...colors, ...(patch ? { patch } : {}), ...(bubbleBox ? { bubbleBox } : {}), ...(sourceStyle ? { sourceStyle } : {}) };
            })(),
            textBox: segment.textBox ?? segment.box,
            textBoxes: segment.textBoxes ?? [segment.textBox ?? segment.box],
            ...(splitGroup ? { splitGroup } : {}),
          };

          // Ghi đè ngay sau khi từng vùng dịch xong, không chờ cả ảnh hoàn tất.
          setOverlaysByImage((previous) => ({
            ...previous,
            [translateImage.id]: [
              ...(previous[translateImage.id] ?? []).filter(
                (overlay) => overlay.id !== nextOverlay.id,
              ),
              nextOverlay,
            ],
          }));
          createdOverlays.push(nextOverlay);
          }
          translationAudit.push({
            page: translateImage.id,
            bubble: `${index + 1}/${segments.length}`,
            sourceLanguage: sourceLanguageForSegment,
            targetLanguage,
            sourceText: segment.text,
            translatedText: fullTranslation,
            box: segment.box,
            status: 'ok',
          });
          console.info('[GG Lens translation] received bubble', {
            page: translateImage.id,
            bubble: `${index + 1}/${segments.length}`,
            sourceText: segment.text,
            translatedText: fullTranslation,
          });
          translatedCount += 1;
        } catch (error) {
          failedCount += 1;
          translationAudit.push({
            page: translateImage.id,
            bubble: `${index + 1}/${segments.length}`,
            sourceLanguage: sourceLanguageForSegment,
            targetLanguage,
            sourceText: segment.text,
            translatedText: '',
            box: segment.box,
            status: 'error',
            error: error instanceof Error ? error.message : String(error),
          });
          console.error('[GG Lens translation] region failed:', {
            index,
            text: segment.text,
            error,
          });
        }
        }));
      }

      console.groupCollapsed(`[GG Lens translation] page audit: ${translateImage.id}`);
      console.table(translationAudit);
      console.groupEnd();

      setOcrText(
        `Đã dịch và ghi đè ${translatedCount}/${segments.length} vùng trong ${Math.round(
          performance.now() - started,
        )}ms${failedCount > 0 ? `; bỏ qua ${failedCount} vùng lỗi.` : '.'}`,
      );
      return { overlays: createdOverlays, failed: failedCount, cacheable: prefetched.cacheable, signed: prefetched.signed };
    } catch (error) {
      console.error('[GG Lens translation] failed:', error);
      setOcrText(`Dịch thất bại: ${error instanceof Error ? error.message : 'lỗi không xác định'}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const capturePointer = (e: React.PointerEvent<HTMLDivElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Một số trình duyệt mobile không hỗ trợ pointer capture đầy đủ.
    }
  };

  const updateResizeSelection = (
    handle: ResizeHandle,
    initialSelection: SelectionRect,
    deltaX: number,
    deltaY: number,
    bounds: { width: number; height: number },
  ) => {
    let { x, y, width, height } = initialSelection;
    const right = initialSelection.x + initialSelection.width;
    const bottom = initialSelection.y + initialSelection.height;

    if (handle.includes("e")) {
      width = Math.max(
        MIN_SELECTION_SIZE,
        Math.min(
          right + deltaX - initialSelection.x,
          bounds.width - initialSelection.x,
        ),
      );
    }

    if (handle.includes("s")) {
      height = Math.max(
        MIN_SELECTION_SIZE,
        Math.min(
          bottom + deltaY - initialSelection.y,
          bounds.height - initialSelection.y,
        ),
      );
    }

    if (handle.includes("w")) {
      const nextX = Math.max(
        0,
        Math.min(initialSelection.x + deltaX, right - MIN_SELECTION_SIZE),
      );
      x = nextX;
      width = right - nextX;
    }

    if (handle.includes("n")) {
      const nextY = Math.max(
        0,
        Math.min(initialSelection.y + deltaY, bottom - MIN_SELECTION_SIZE),
      );
      y = nextY;
      height = bottom - nextY;
    }

    return clampSelection({ x, y, width, height }, bounds);
  };

  const handleMouseDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isProcessing) return;

    const point = getCanvasPoint(e);

    if (!point) return;

    capturePointer(e);

    interactionRef.current = {
      mode: "create",
      startX: point.x,
      startY: point.y,
    };

    setSelection({
      x: point.x,
      y: point.y,
      width: 0,
      height: 0,
    });
    setIsSelecting(true);
  };

  const handleMouseMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;

    if (!interaction) return;

    const point = getCanvasPoint(e);

    if (!point) return;

    if (interaction.mode === "create") {
      setSelection({
        x: point.x < interaction.startX ? point.x : interaction.startX,
        y: point.y < interaction.startY ? point.y : interaction.startY,
        width: Math.abs(point.x - interaction.startX),
        height: Math.abs(point.y - interaction.startY),
      });

      return;
    }

    if (interaction.mode === "move") {
      setSelection(
        clampSelection(
          {
            ...interaction.initialSelection,
            x: interaction.initialSelection.x + (point.x - interaction.startX),
            y: interaction.initialSelection.y + (point.y - interaction.startY),
          },
          point.bounds,
        ),
      );

      return;
    }

    setSelection(
      updateResizeSelection(
        interaction.handle,
        interaction.initialSelection,
        point.x - interaction.startX,
        point.y - interaction.startY,
        point.bounds,
      ),
    );
  };

  const handleMouseUp = () => {
    const interaction = interactionRef.current;

    interactionRef.current = null;
    setIsSelecting(false);

    if (!interaction) return;

    if (interaction.mode !== "create") {
      return;
    }

    if (
      selection.width < MIN_SELECTION_SIZE ||
      selection.height < MIN_SELECTION_SIZE
    ) {
      const canvas = canvasRef.current;

      if (!canvas) return;

      const rect = canvas.getBoundingClientRect();
      const defaultSize = Math.max(
        MIN_SELECTION_SIZE * 2,
        Math.min(rect.width, rect.height) * 0.28,
      );

      setSelection({
        x: Math.max(
          0,
          Math.min(selection.x - defaultSize / 2, rect.width - defaultSize),
        ),
        y: Math.max(
          0,
          Math.min(selection.y - defaultSize / 2, rect.height - defaultSize),
        ),
        width: defaultSize,
        height: defaultSize,
      });
    }
  };

  const startMoveSelection = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();

    if (isProcessing || selection.width === 0) return;

    const point = getCanvasPoint(e);

    if (!point) return;

    capturePointer(e);

    interactionRef.current = {
      mode: "move",
      startX: point.x,
      startY: point.y,
      initialSelection: selection,
    };
    setIsSelecting(true);
  };

  const startResizeSelection = (
    handle: ResizeHandle,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    e.stopPropagation();

    if (isProcessing || selection.width === 0) return;

    const point = getCanvasPoint(e);

    if (!point) return;

    capturePointer(e);

    interactionRef.current = {
      mode: "resize",
      handle,
      startX: point.x,
      startY: point.y,
      initialSelection: selection,
    };
    setIsSelecting(true);
  };

  const clearSelection = () => {
    interactionRef.current = null;
    setIsSelecting(false);
    setSelection({
      x: 0,
      y: 0,
      width: 0,
      height: 0,
    });
  };

  const resetImageSession = () => {
    setImages([]);
    setCurrentIndex(0);
    setOverlaysByImage({});
    setPendingGGSegments({});
    setActiveOverlayId(null);
    setHoveredOverlayId(null);
    setDraftSelection(null);
    setDraftOcrText("");
    setEditorSentence("");
    setEditorTranslation("");
    setOcrText("");
  };

  const scanSelection = async () => {
    if (
      selection.width < MIN_SELECTION_SIZE ||
      selection.height < MIN_SELECTION_SIZE
    ) {
      setOcrText("Selection is too small. Resize the scan area and try again.");
      return;
    }

    const selectionToScan = selection;
    await runOCR(selectionToScan);
    clearSelection();
  };

  const selectOverlay = (overlayId: string) => {
    const overlay = currentOverlays.find((item) => item.id === overlayId);

    if (!overlay) return;

    setDraftSelection(null);
    setDraftOcrText("");
    setActiveOverlayId(overlayId);
    setEditorSentence(overlay.sentenceText);
    setEditorTranslation(overlay.translatedText);
  };

  const closeOverlayEditor = () => {
    setActiveOverlayId(null);
    setDraftSelection(null);
    setDraftOcrText("");
    setEditorSentence("");
    setEditorTranslation("");
  };

  const applyOverlaySentence = async () => {
    if (!currentImage || !editorSentence.trim()) {
      return;
    }

    try {
      setIsUpdatingOverlay(true);

      const nextSentence = editorSentence.trim();
      const translatedText = await translateText(
        nextSentence,
        targetLanguage,
        sourceLanguage,
        undefined,
        "google",
        { googleWebOnly: true },
      );

      if (activeOverlayId) {
        setOverlaysByImage((prev) => ({
          ...prev,
          [currentImage.id]: (prev[currentImage.id] ?? []).map((overlay) =>
            overlay.id === activeOverlayId
              ? {
                  ...overlay,
                  sentenceText: nextSentence,
                  translatedText,
                }
              : overlay,
          ),
        }));
      } else if (draftSelection) {
        const newOverlay: TranslationOverlay = {
          id:
            typeof crypto !== "undefined" && "randomUUID" in crypto
              ? crypto.randomUUID()
              : [
                  currentImage.id,
                  draftSelection.x,
                  draftSelection.y,
                  draftSelection.width,
                  draftSelection.height,
                ].join("_"),
          x: draftSelection.x,
          y: draftSelection.y,
          width: draftSelection.width,
          height: draftSelection.height,
          ocrText: draftOcrText,
          sentenceText: nextSentence,
          translatedText,
        };

        setOverlaysByImage((prev) => ({
          ...prev,
          [currentImage.id]: [...(prev[currentImage.id] ?? []), newOverlay],
        }));

        setActiveOverlayId(newOverlay.id);
        setDraftSelection(null);
        setDraftOcrText("");
        setEditorTranslation(translatedText);
      }
    } catch (error) {
      console.error(error);
    } finally {
      setIsUpdatingOverlay(false);
    }
  };

  const saveEditedTranslation = () => {
    if (!currentImage || !activeOverlayId || !editorTranslation.trim()) {
      return;
    }

    const nextSentence = editorSentence.trim();
    const nextTranslation = editorTranslation.trim();

    setOverlaysByImage((prev) => ({
      ...prev,
      [currentImage.id]: (prev[currentImage.id] ?? []).map((overlay) =>
        overlay.id === activeOverlayId
          ? {
              ...overlay,
              sentenceText: nextSentence || overlay.sentenceText,
              translatedText: nextTranslation,
            }
          : overlay,
      ),
    }));
  };

  const deleteOverlay = (overlayId: string) => {
    if (!currentImage) return;

    if (activeOverlayId === overlayId) {
      setActiveOverlayId(null);
      setEditorSentence("");
      setEditorTranslation("");
    }

    setOverlaysByImage((prev) => ({
      ...prev,
      [currentImage.id]: (prev[currentImage.id] ?? []).filter(
        (overlay) => overlay.id !== overlayId,
      ),
    }));
  };

  // Đợt 12B: ô thuộc một câu tách khung lấy cỡ chữ chung với các phần còn lại trên trang.
  const getOverlayStyle = (overlay: TranslationOverlay) => {
    const siblings = overlay.splitGroup ? currentOverlays.filter((other) => other.splitGroup === overlay.splitGroup) : [overlay];
    const group = siblings.includes(overlay) ? siblings : [overlay];
    return computeOverlayStyles(group, imageSize, displaySize, { fitBubble: true })[group.indexOf(overlay)];
  };
  const getPatchStyle = (overlay: TranslationOverlay) =>
    computePatchStyle(overlay, imageSize, displaySize);

  const getOverlayEditorStyle = (region: SelectionRect) => {
    if (!imageSize.width || !imageSize.height || !displaySize.width) {
      return null;
    }

    const scaleX = displaySize.width / imageSize.width;
    const scaleY = displaySize.height / imageSize.height;
    const overlayStyle = {
      left: region.x * scaleX,
      top: region.y * scaleY,
      width: region.width * scaleX,
      height: region.height * scaleY,
    };

    const panelWidth = Math.min(280, Math.max(220, displaySize.width * 0.32));
    const gap = 14;
    const panelHeight = Math.min(440, Math.max(240, displaySize.height - 24));
    const fitsRight =
      overlayStyle.left + overlayStyle.width + gap + panelWidth <=
      displaySize.width;

    const left = fitsRight
      ? overlayStyle.left + overlayStyle.width + gap
      : Math.max(12, overlayStyle.left - panelWidth - gap);

    const top = Math.max(
      12,
      Math.min(overlayStyle.top, displaySize.height - panelHeight - 12),
    );

    return {
      left,
      top,
      width: panelWidth,
      maxHeight: panelHeight,
      overflowY: 'auto' as const,
    };
  };

  // Hàm fetch manga từ URL
  const fetchMangaFromUrl = async (url: string) => {
    try {
      setIsFetchingManga(true);
      const response = await fetch("/api/fetch-manga", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await response.json();

      if (data.success && data.images && data.images.length > 0) {
        // Đánh số thứ tự rõ ràng từ 1 đến N
        const sortedImages = data.images.map(
          (imgUrl: string, index: number) => ({
            id: `page_${String(index + 1).padStart(3, "0")}`,
            url: imgUrl,
          }),
        );

        setImages(sortedImages);
        setCurrentIndex(0);
        drawImage(sortedImages[0].url);
        setOcrText(`Đã lấy ${sortedImages.length} ảnh từ URL.`);
      } else {
        setOcrText(data.error || "Không lấy được ảnh.");
      }
    } catch (error) {
      console.error(error);
      setOcrText("Lỗi kết nối server.");
    } finally {
      setIsFetchingManga(false);
    }
  };

  // RETURN DUY NHẤT
  return {
    activeOverlay,
    activeOverlayId,
    activeEditorRegion,
    applyOverlaySentence,
    canvasRef,
    closeOverlayEditor,
    currentIndex,
    currentOverlays,
    deletePage,
    deleteOverlay,
    downloadCurrentImage,
    editorSentence,
    editorTranslation,
    getOverlayStyle,
    getPatchStyle,
    getOverlayEditorStyle,
    handleDrop,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleUpload,
    hoveredOverlayId,
    images,
    overlaysByImage,
    imageToolStatus,
    imageSize,
    isDragging,
    isProcessing,
    ocrChunkHeight,
    setOcrChunkHeight,
    isSelecting,
    isUpdatingOverlay,
    mergeImages,
    movePage,
    ocrText,
    clearSelection,
    resetImageSession,
    scanEntireImage,
    testRapidOCR,
    testRapidOCRWithComicDetector,
    scanWithGGLens,
    cancelScan,
    translateGGResults,
    scanSelection,
    saveEditedTranslation,
    startMoveSelection,
    startResizeSelection,
    textInput,
    textOutput,
    textTranslationError,
    setTextTranslationError,
    textTranslationProgress,
    textChunkMappings,
    setTextOutput,
    textSourceLanguage,
    textTargetLanguage,
    textTranslationModel,
    setTextTranslationModel,
    isTranslatingText,
    handleTranslateText,
    cropCurrentImage,
    removeBackgroundFromCurrentImage,
    removeBackgroundStrength,
    selectPage,
    selection,
    selectOverlay,
    setHoveredOverlayId,
    setIsDragging,
    setEditorSentence,
    setEditorTranslation,
    setSourceLanguage,
    setTargetLanguage,
    setTextInput,
    setTextSourceLanguage,
    setTextTargetLanguage,
    setRemoveBackgroundStrength,
    translatorMode,
    setTranslatorMode,
    sourceLanguage,
    targetLanguage,
    theme,
    isFetchingManga,
    fetchMangaFromUrl,
    drawImage,
    setImages,
    setCurrentIndex,
  };
}
