// components/ocrUtils.ts
import Tesseract from "tesseract.js";
import type {
  InkBounds,
  OCRAttempt,
  OCRCandidate,
  OCRLine,
  SelectionRect,
  TranslationOverlay,
} from "@/components/types";

// Reuse the OCR worker between requests. Tesseract.recognize() creates and
// downloads a new worker/language model every time, which makes the automatic
// translation button appear to hang on the first page and stay slow afterwards.
type OCRWorker = Awaited<ReturnType<typeof Tesseract.createWorker>>;
const ocrWorkers = new Map<string, Promise<OCRWorker>>();

const getOCRWorker = (language: string) => {
  const cachedWorker = ocrWorkers.get(language);
  if (cachedWorker) return cachedWorker;

  // Next.js có thể giữ workerPath tuyệt đối của máy đã build bundle
  // (ví dụ D:\\ROOT). Khi chạy ở máy khác, luôn resolve worker từ project
  // hiện tại; phía browser vẫn dùng worker mặc định của Tesseract.
  const nodeWorkerOptions = typeof window === "undefined"
    ? {
        workerPath: `${process.cwd()}/node_modules/tesseract.js/src/worker-script/node/index.js`,
      }
    : {};

  const workerPromise = Tesseract.createWorker(language, 1, {
    ...nodeWorkerOptions,
    logger: (message) => {
      if (message.status === "recognizing text") {
        console.log(`OCR: ${Math.round(message.progress * 100)}%`);
      }
    },
  }).catch((error) => {
    ocrWorkers.delete(language);
    throw error;
  });

  ocrWorkers.set(language, workerPromise);
  return workerPromise;
};

// Tesseract.js only returns plain text through Tesseract.recognize(). Use the
// cached worker directly when layout data is needed for OCR preview/debugging.
export const recognizeWithLayout = async (
  image: HTMLCanvasElement,
  language: string,
  pageSegMode: Tesseract.PSM,
) => {
  const worker = await getOCRWorker(language);
  await worker.setParameters({
    tessedit_pageseg_mode: pageSegMode,
    preserve_interword_spaces: '1',
  });
  return worker.recognize(
    image,
    {},
    { text: true, blocks: true },
  );
};

export const preprocessCanvas = (sourceCanvas: HTMLCanvasElement) => {
  const processedCanvas = document.createElement("canvas");

  processedCanvas.width = sourceCanvas.width;
  processedCanvas.height = sourceCanvas.height;

  const ctx = processedCanvas.getContext("2d");

  if (!ctx) return sourceCanvas;

  ctx.drawImage(sourceCanvas, 0, 0);

  const imageData = ctx.getImageData(
    0,
    0,
    processedCanvas.width,
    processedCanvas.height,
  );

  const data = imageData.data;
  let brightnessTotal = 0;

  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;

    brightnessTotal += gray;

    data[i] = gray;
    data[i + 1] = gray;
    data[i + 2] = gray;
  }

  const averageBrightness =
    brightnessTotal / (processedCanvas.width * processedCanvas.height);

  const threshold = Math.max(110, Math.min(190, averageBrightness));

  for (let i = 0; i < data.length; i += 4) {
    const contrasted = (data[i] - threshold) * 1.6 + 128;
    const value = contrasted > 132 ? 255 : 0;

    data[i] = value;
    data[i + 1] = value;
    data[i + 2] = value;
  }

  ctx.putImageData(imageData, 0, 0);

  return processedCanvas;
};

export const createGrayscaleCanvas = (sourceCanvas: HTMLCanvasElement) => {
  const processedCanvas = document.createElement("canvas");

  processedCanvas.width = sourceCanvas.width;
  processedCanvas.height = sourceCanvas.height;

  const ctx = processedCanvas.getContext("2d");

  if (!ctx) return sourceCanvas;

  ctx.drawImage(sourceCanvas, 0, 0);

  const imageData = ctx.getImageData(
    0,
    0,
    processedCanvas.width,
    processedCanvas.height,
  );

  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    const gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;

    const contrasted = Math.max(0, Math.min(255, (gray - 128) * 1.15 + 128));

    data[i] = contrasted;
    data[i + 1] = contrasted;
    data[i + 2] = contrasted;
  }

  ctx.putImageData(imageData, 0, 0);

  return processedCanvas;
};

export const detectInkBounds = (
  sourceCanvas: HTMLCanvasElement,
): InkBounds | null => {
  const ctx = sourceCanvas.getContext("2d");

  if (!ctx) return null;

  const { width, height } = sourceCanvas;

  if (!width || !height) return null;

  const imageData = ctx.getImageData(0, 0, width, height);

  const data = imageData.data;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = (y * width + x) * 4;
      const value = data[index];

      if (value < 215) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX === -1 || maxY === -1) {
    return null;
  }

  const paddingX = Math.max(12, Math.round((maxX - minX + 1) * 0.12));
  const paddingY = Math.max(12, Math.round((maxY - minY + 1) * 0.12));

  const x = Math.max(0, minX - paddingX);
  const y = Math.max(0, minY - paddingY);
  const croppedWidth = Math.min(width - x, maxX - minX + 1 + paddingX * 2);
  const croppedHeight = Math.min(height - y, maxY - minY + 1 + paddingY * 2);

  if (croppedWidth < width * 0.18 || croppedHeight < height * 0.18) {
    return null;
  }

  return {
    x,
    y,
    width: croppedWidth,
    height: croppedHeight,
  };
};

export const cropCanvasToBounds = (
  sourceCanvas: HTMLCanvasElement,
  bounds: InkBounds | null,
) => {
  if (!bounds) return sourceCanvas;

  const croppedCanvas = document.createElement("canvas");

  croppedCanvas.width = bounds.width;
  croppedCanvas.height = bounds.height;

  const ctx = croppedCanvas.getContext("2d");

  if (!ctx) return sourceCanvas;

  ctx.drawImage(
    sourceCanvas,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    0,
    0,
    bounds.width,
    bounds.height,
  );

  return croppedCanvas;
};

export const normalizeTextForTranslation = (text: string, language: string) => {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return "";

  if (language === "jpn") {
    return lines
      .join("")
      .replace(/\s+/g, "")
      .replace(/([。、「」！？])\1+/g, "$1")
      .trim();
  }

  if (language === "chi_sim") {
    return lines.join("").replace(/\s+/g, "").trim();
  }

  return lines
    .join(" ")
    .replace(/\s+([,.!?;:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
};

export const isCjkLanguage = (language: string) =>
  ["jpn", "kor", "chi_sim"].includes(language);

export const getLanguageFamily = (language: string) => {
  if (language.startsWith("jpn")) return "jpn";
  if (language.startsWith("chi_sim")) {
    return "chi_sim";
  }
  if (language.startsWith("kor")) return "kor";

  return language;
};

export const getRecognitionLanguages = (language: string) => {
  if (language === "auto") {
    return ["jpn_vert", "jpn", "chi_sim_vert", "chi_sim", "kor", "eng"];
  }

  if (language === "jpn") {
    return ["jpn_vert", "jpn"];
  }

  if (language === "chi_sim") {
    return ["chi_sim_vert", "chi_sim"];
  }

  return [language];
};

export const removeRepeatedPhrases = (str: string): string => {
  if (!str || typeof str !== 'string') return '';
  let s = str.trim();

  // 1. Remove duplicate lines
  const lines = s.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const dedupedLines: string[] = [];
  for (const line of lines) {
    if (
      dedupedLines.length === 0 ||
      dedupedLines[dedupedLines.length - 1].toLowerCase() !== line.toLowerCase()
    ) {
      dedupedLines.push(line);
    }
  }
  s = dedupedLines.join('\n');

  // 2. Remove consecutive repeated phrases (1 to 8 words)
  let prev = '';
  for (let iter = 0; iter < 6; iter++) {
    if (s === prev) break;
    prev = s;
    s = s.replace(
      /\b([\p{L}\p{N}'’\.,!?]+(?:\s+[\p{L}\p{N}'’\.,!?]+){0,7})\s+\1(?=[\s\.,!?]|$)/giu,
      '$1',
    );
  }

  // 3. Remove consecutive repeated sentences
  s = s.replace(/([^\.\?!]+[\.\?!]+)\s*\1+/giu, '$1');

  return s.trim();
};

export const cleanOCRText = (text: string) =>
  removeRepeatedPhrases(
    text.replace(/\n+/g, "\n").replace(/[|]/g, "I").trim(),
  );

export const reorderVerticalLines = (lines: OCRLine[], language: string) => {
  const normalizedLines = lines
    .map((line) => ({
      text: line.text.trim(),
      x: line.bbox?.x0 ?? 0,
      y: line.bbox?.y0 ?? 0,
    }))
    .filter((line) => line.text);

  if (normalizedLines.length === 0) {
    return "";
  }

  const averageLineLength =
    normalizedLines.reduce((total, line) => total + line.text.length, 0) /
    normalizedLines.length;

  const shouldTreatAsVertical =
    isCjkLanguage(language) &&
    normalizedLines.length > 1 &&
    averageLineLength <= 12;

  if (!shouldTreatAsVertical) {
    return normalizedLines.map((line) => line.text).join("\n");
  }

  return normalizedLines
    .sort((a, b) => {
      if (Math.abs(a.x - b.x) > 12) {
        return a.x - b.x;
      }

      return a.y - b.y;
    })
    .map((line) => line.text)
    .join("\n");
};

export const mergeOCRLines = (lines: OCRLine[]) => {
  const source = lines
    .map((line) => ({
      text: cleanOCRText(line.text ?? ''),
      bbox: line.bbox,
    }))
    .filter((line) => line.text && line.bbox);

  const ordered = [...source].sort((a, b) => {
    const ay = a.bbox!.y0;
    const by = b.bbox!.y0;
    const rowTolerance = Math.max(
      12,
      Math.min(a.bbox!.y1 - a.bbox!.y0, b.bbox!.y1 - b.bbox!.y0) * 0.65,
    );
    return Math.abs(ay - by) <= rowTolerance ? a.bbox!.x0 - b.bbox!.x0 : ay - by;
  });

  const merged: OCRLine[] = [];
  for (const line of ordered) {
    const bbox = line.bbox!;
    const previous = merged[merged.length - 1];
    if (!previous?.bbox) {
      merged.push({ text: line.text, bbox: { ...bbox } });
      continue;
    }

    const previousBox = previous.bbox;
    const previousHeight = previousBox.y1 - previousBox.y0;
    const verticalGap = bbox.y0 - previousBox.y1;
    const horizontalOverlap = Math.max(
      0,
      Math.min(previousBox.x1, bbox.x1) - Math.max(previousBox.x0, bbox.x0),
    );
    const smallerWidth = Math.max(
      1,
      Math.min(previousBox.x1 - previousBox.x0, bbox.x1 - bbox.x0),
    );
    const sameTextRegion =
      verticalGap <= Math.max(28, previousHeight * 1.45) &&
      horizontalOverlap / smallerWidth >= 0.12;

    if (sameTextRegion) {
      previous.text = `${previous.text} ${line.text}`.replace(/\s+/g, ' ').trim();
      previousBox.x0 = Math.min(previousBox.x0, bbox.x0);
      previousBox.y0 = Math.min(previousBox.y0, bbox.y0);
      previousBox.x1 = Math.max(previousBox.x1, bbox.x1);
      previousBox.y1 = Math.max(previousBox.y1, bbox.y1);
    } else {
      const duplicate = merged.some((item) => {
        if (!item.bbox) return false;
        const same = item.text.toLowerCase() === line.text.toLowerCase();
        const overlap = Math.max(
          0,
          Math.min(item.bbox.x1, bbox.x1) - Math.max(item.bbox.x0, bbox.x0),
        );
        return same && overlap > 0;
      });
      if (!duplicate) merged.push({ text: line.text, bbox: { ...bbox } });
    }
  }

  return merged;
};

export const cleanGroupedOCRText = (text: string) =>
  removeRepeatedPhrases(
    text
      .replace(/\bI'E\b/gi, "I'VE")
      .replace(/^I\s+(?=(?:LORD|WHAT|THANK|YOU'VE|THOSE)\b)/gim, '')
      .replace(/(\b(?:OF|GOT|OVERLOOK)\s+)I(?=\s+[A-Z0-9])/gi, '$1')
      .replace(/\bI\s+(?=WHAT\b)/gi, '')
      .replace(/([A-Za-z])-\s+([A-Za-z])/g, '$1$2')
      .replace(/[|¦]/g, 'I')
      .replace(/[“”„]/g, '"')
      .replace(/[‘’]/g, "'")
      .replace(/\s+/g, ' ')
      .replace(/\b([A-Za-z]{1,3})\s+\1\b/gi, '$1')
      .replace(/\s+[\\/|]+\s*$/gm, '')
      .replace(/\s+[a-z]\s*$/gm, '')
      .trim(),
  );

export const sortOCRLinesMangaOrder = (lines: OCRLine[]) => {
  const sorted: OCRLine[] = [];
  const rowTolerance = (line: OCRLine) =>
    Math.max(24, ((line.bbox?.y1 ?? 0) - (line.bbox?.y0 ?? 0)) * 0.8);

  for (const line of lines.filter((item) => item.bbox && item.text.trim())) {
    const centerY = (line.bbox!.y0 + line.bbox!.y1) / 2;
    const existingRow = sorted.filter((item) => {
      const itemCenterY = (item.bbox!.y0 + item.bbox!.y1) / 2;
      return Math.abs(itemCenterY - centerY) <= Math.max(rowTolerance(line), rowTolerance(item));
    });

    if (existingRow.length === 0) {
      sorted.push(line);
      continue;
    }

    const insertBefore = sorted.findIndex((item) => {
      const itemCenterY = (item.bbox!.y0 + item.bbox!.y1) / 2;
      if (Math.abs(itemCenterY - centerY) > Math.max(rowTolerance(line), rowTolerance(item))) {
        return itemCenterY > centerY;
      }
      return item.bbox!.x1 < line.bbox!.x1;
    });
    sorted.splice(insertBefore < 0 ? sorted.length : insertBefore, 0, line);
  }

  return sorted;
};

export const getOCRAttempts = (language: string): OCRAttempt[] => {
  const family = getLanguageFamily(language);

  if (family === "jpn") {
    return [
      {
        label: "raw-vert",
        psm: Tesseract.PSM.SINGLE_BLOCK_VERT_TEXT,
        canvasType: "raw",
      },
      {
        label: "gray-vert",
        psm: Tesseract.PSM.SINGLE_BLOCK_VERT_TEXT,
        canvasType: "grayscale",
      },
      {
        label: "raw-line",
        psm: Tesseract.PSM.SINGLE_LINE,
        canvasType: "raw",
      },
      {
        label: "gray-auto",
        psm: Tesseract.PSM.AUTO,
        canvasType: "grayscale",
      },
    ];
  }

  if (family === "chi_sim") {
    return [
      {
        label: "raw-vert",
        psm: Tesseract.PSM.SINGLE_BLOCK_VERT_TEXT,
        canvasType: "raw",
      },
      {
        label: "gray-vert",
        psm: Tesseract.PSM.SINGLE_BLOCK_VERT_TEXT,
        canvasType: "grayscale",
      },
      {
        label: "gray-auto",
        psm: Tesseract.PSM.AUTO,
        canvasType: "grayscale",
      },
      {
        label: "raw-line",
        psm: Tesseract.PSM.SINGLE_LINE,
        canvasType: "raw",
      },
    ];
  }

  if (family === "kor") {
    return [
      {
        label: "raw-line",
        psm: Tesseract.PSM.SINGLE_LINE,
        canvasType: "raw",
      },
      {
        label: "gray-auto",
        psm: Tesseract.PSM.AUTO,
        canvasType: "grayscale",
      },
      {
        label: "gray-block",
        psm: Tesseract.PSM.SINGLE_BLOCK,
        canvasType: "grayscale",
      },
      {
        label: "processed-auto",
        psm: Tesseract.PSM.AUTO,
        canvasType: "processed",
      },
    ];
  }

  return [
    {
      label: "default-raw-line",
      psm: Tesseract.PSM.SINGLE_LINE,
      canvasType: "raw",
    },
    {
      label: "default-processed-block",
      psm: Tesseract.PSM.SINGLE_BLOCK,
      canvasType: "processed",
    },
  ];
};

export const getScriptStats = (text: string) => {
  const compactText = text.replace(/\s+/g, "");
  const total = compactText.length || 1;

  const latinCount = compactText.match(/[A-Za-z]/g)?.length ?? 0;
  const japaneseCount =
    compactText.match(/[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/g)?.length ??
    0;
  const koreanCount =
    compactText.match(/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/g)?.length ??
    0;
  const hanCount =
    compactText.match(/[\u3400-\u4dbf\u4e00-\u9fff]/g)?.length ?? 0;

  return {
    total,
    latinRatio: latinCount / total,
    japaneseRatio: japaneseCount / total,
    koreanRatio: koreanCount / total,
    hanRatio: hanCount / total,
  };
};

export const getOCRScore = (
  text: string,
  confidence: number,
  language: string,
) => {
  const family = getLanguageFamily(language);
  const compactText = text.replace(/\s+/g, "");

  if (!compactText) {
    return -Infinity;
  }

  const { latinRatio, japaneseRatio, koreanRatio, hanRatio } =
    getScriptStats(compactText);

  const symbolRatio =
    (compactText.match(
      /[^A-Za-z0-9\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/g,
    )?.length ?? 0) / compactText.length;

  if (family === "jpn") {
    const verticalBonus = language.includes("_vert") ? 18 : 0;

    return (
      confidence +
      japaneseRatio * 80 -
      latinRatio * 65 -
      symbolRatio * 45 +
      verticalBonus
    );
  }

  if (family === "kor") {
    return confidence + koreanRatio * 80 - latinRatio * 65 - symbolRatio * 45;
  }

  if (family === "chi_sim") {
    return confidence + hanRatio * 80 - latinRatio * 65 - symbolRatio * 45;
  }

  return confidence - latinRatio * 5;
};

export const chooseBestCandidate = (
  candidates: OCRCandidate[],
  selectedLanguage: string,
) => {
  const validCandidates = candidates
    .filter((candidate) => candidate.textForTranslation)
    .sort((a, b) => b.score - a.score);

  if (validCandidates.length === 0) {
    return null;
  }

  if (selectedLanguage !== "auto") {
    return validCandidates[0];
  }

  const bestCjkCandidate = validCandidates
    .filter((candidate) =>
      ["jpn", "kor", "chi_sim"].includes(candidate.languageFamily),
    )
    .sort((a, b) => b.score - a.score)[0];

  const bestEnglishCandidate = validCandidates
    .filter((candidate) => candidate.languageFamily === "eng")
    .sort((a, b) => b.score - a.score)[0];

  if (!bestEnglishCandidate) {
    return bestCjkCandidate ?? validCandidates[0];
  }

  if (!bestCjkCandidate) {
    return bestEnglishCandidate;
  }

  if (
    bestCjkCandidate.scriptRatio >= 0.45 &&
    bestCjkCandidate.confidence >= 20
  ) {
    return bestCjkCandidate;
  }

  if (
    bestCjkCandidate.scriptRatio >= 0.3 &&
    bestCjkCandidate.score + 12 >= bestEnglishCandidate.score
  ) {
    return bestCjkCandidate;
  }

  return bestEnglishCandidate.score > bestCjkCandidate.score + 18
    ? bestEnglishCandidate
    : bestCjkCandidate;
};

export const preprocessForFullPageManga = (
  sourceCanvas: HTMLCanvasElement,
): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;

  const scale = 1.9;
  canvas.width = Math.floor(sourceCanvas.width * scale);
  canvas.height = Math.floor(sourceCanvas.height * scale);

  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;

  for (let i = 0; i < data.length; i += 4) {
    let gray = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
    gray = (gray - 85) * 2.5 + 85;
    gray = Math.max(0, Math.min(255, gray));
    data[i] = data[i + 1] = data[i + 2] = gray;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
};

export const extractCanvasRegion = (
  sourceCanvas: HTMLCanvasElement,
  bounds: {
    x: number;
    y: number;
    width: number;
    height: number;
  },
) => {
  const safeX = Math.max(0, Math.round(bounds.x));
  const safeY = Math.max(0, Math.round(bounds.y));
  const safeWidth = Math.max(1, Math.round(bounds.width));
  const safeHeight = Math.max(1, Math.round(bounds.height));

  const canvas = document.createElement("canvas");
  canvas.width = Math.min(safeWidth, sourceCanvas.width - safeX);
  canvas.height = Math.min(safeHeight, sourceCanvas.height - safeY);

  const ctx = canvas.getContext("2d");

  if (!ctx) return sourceCanvas;

  ctx.drawImage(
    sourceCanvas,
    safeX,
    safeY,
    canvas.width,
    canvas.height,
    0,
    0,
    canvas.width,
    canvas.height,
  );

  return canvas;
};

const colorDistance = (
  r1: number,
  g1: number,
  b1: number,
  r2: number,
  g2: number,
  b2: number,
) =>
  Math.sqrt(
    (r1 - r2) * (r1 - r2) + (g1 - g2) * (g1 - g2) + (b1 - b2) * (b1 - b2),
  );

export const removeBackgroundFromCanvas = (
  sourceCanvas: HTMLCanvasElement,
  options?: {
    strength?: number;
  },
) => {
  const canvas = document.createElement("canvas");
  canvas.width = sourceCanvas.width;
  canvas.height = sourceCanvas.height;

  const ctx = canvas.getContext("2d", {
    willReadFrequently: true,
  });

  if (!ctx) return sourceCanvas;

  ctx.drawImage(sourceCanvas, 0, 0);

  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const visited = new Uint8Array(width * height);
  const queue = new Uint32Array(width * height);
  let queueStart = 0;
  let queueEnd = 0;

  const borderPixels: Array<[number, number, number]> = [];

  const pushSampleColor = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    borderPixels.push([data[index], data[index + 1], data[index + 2]]);
  };

  const sampleRadius = Math.max(
    1,
    Math.min(12, Math.floor(Math.min(width, height) * 0.04)),
  );

  const pushCornerBlock = (startX: number, startY: number) => {
    for (let y = startY; y < startY + sampleRadius; y += 1) {
      for (let x = startX; x < startX + sampleRadius; x += 1) {
        pushSampleColor(Math.min(width - 1, x), Math.min(height - 1, y));
      }
    }
  };

  pushCornerBlock(0, 0);
  pushCornerBlock(Math.max(0, width - sampleRadius), 0);
  pushCornerBlock(0, Math.max(0, height - sampleRadius));
  pushCornerBlock(
    Math.max(0, width - sampleRadius),
    Math.max(0, height - sampleRadius),
  );

  const averageBorder = borderPixels.reduce(
    (acc, [r, g, b]) => {
      acc.r += r;
      acc.g += g;
      acc.b += b;
      return acc;
    },
    { r: 0, g: 0, b: 0 },
  );

  const count = Math.max(1, borderPixels.length);
  const normalizedStrength = Math.max(
    0,
    Math.min(1, (options?.strength ?? 50) / 100),
  );
  const backgroundR = averageBorder.r / count;
  const backgroundG = averageBorder.g / count;
  const backgroundB = averageBorder.b / count;

  const backgroundDistances = borderPixels.map(([r, g, b]) =>
    colorDistance(r, g, b, backgroundR, backgroundG, backgroundB),
  );
  const backgroundDistanceMean =
    backgroundDistances.reduce((sum, value) => sum + value, 0) / count;
  const backgroundDistanceVariance =
    backgroundDistances.reduce((sum, value) => {
      const delta = value - backgroundDistanceMean;
      return sum + delta * delta;
    }, 0) / count;
  const backgroundDistanceStd = Math.sqrt(backgroundDistanceVariance);
  const hardThreshold = Math.max(
    18,
    Math.min(
      84,
      backgroundDistanceMean +
        backgroundDistanceStd * (1.1 + normalizedStrength * 1.2) +
        normalizedStrength * 10,
    ),
  );
  const softThreshold = Math.min(
    112,
    hardThreshold +
      Math.max(8, backgroundDistanceStd * (0.45 + normalizedStrength * 0.75)) +
      normalizedStrength * 8,
  );

  const isBackgroundLike = (pixelIndex: number) => {
    const r = data[pixelIndex];
    const g = data[pixelIndex + 1];
    const b = data[pixelIndex + 2];
    const alpha = data[pixelIndex + 3];

    if (alpha === 0) return true;

    const brightness = (r + g + b) / 3;
    const distance = colorDistance(
      r,
      g,
      b,
      backgroundR,
      backgroundG,
      backgroundB,
    );
    const saturation = Math.max(r, g, b) - Math.min(r, g, b);

    if (distance <= hardThreshold) {
      return true;
    }

    return (
      brightness > 248 - normalizedStrength * 12 &&
      saturation < 20 + normalizedStrength * 18 &&
      distance <= softThreshold
    );
  };

  const enqueue = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) {
      return;
    }

    const pointIndex = y * width + x;

    if (visited[pointIndex]) return;

    const pixelIndex = pointIndex * 4;

    if (!isBackgroundLike(pixelIndex)) return;

    visited[pointIndex] = 1;
    queue[queueEnd] = pointIndex;
    queueEnd += 1;
  };

  for (let x = 0; x < width; x += 1) {
    enqueue(x, 0);
    enqueue(x, height - 1);
  }

  for (let y = 1; y < height - 1; y += 1) {
    enqueue(0, y);
    enqueue(width - 1, y);
  }

  while (queueStart < queueEnd) {
    const pointIndex = queue[queueStart];
    queueStart += 1;
    const x = pointIndex % width;
    const y = Math.floor(pointIndex / width);
    const pixelIndex = pointIndex * 4;

    data[pixelIndex + 3] = 0;

    enqueue(x + 1, y);
    enqueue(x - 1, y);
    enqueue(x, y + 1);
    enqueue(x, y - 1);
    enqueue(x + 1, y + 1);
    enqueue(x - 1, y - 1);
    enqueue(x + 1, y - 1);
    enqueue(x - 1, y + 1);
  }

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;

    const distance = colorDistance(
      data[i],
      data[i + 1],
      data[i + 2],
      backgroundR,
      backgroundG,
      backgroundB,
    );
    const brightness = (data[i] + data[i + 1] + data[i + 2]) / 3;
    const saturation =
      Math.max(data[i], data[i + 1], data[i + 2]) -
      Math.min(data[i], data[i + 1], data[i + 2]);

    if (distance <= hardThreshold) {
      data[i + 3] = 0;
      continue;
    }

    if (
      distance < softThreshold &&
      brightness > 238 - normalizedStrength * 18 &&
      saturation < 24 + normalizedStrength * 26
    ) {
      const fadeRatio =
        (distance - hardThreshold) / Math.max(1, softThreshold - hardThreshold);
      data[i + 3] = Math.round(Math.max(0, Math.min(255, 255 * fadeRatio)));
    } else if (
      brightness > 248 - normalizedStrength * 12 &&
      saturation < 18 + normalizedStrength * 16 &&
      distance < softThreshold + 4 + normalizedStrength * 10
    ) {
      data[i + 3] = Math.min(
        data[i + 3],
        Math.round(220 - normalizedStrength * 80),
      );
    }
  }

  const resultData = new Uint8ClampedArray(data);

  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const pointIndex = y * width + x;
      const pixelIndex = pointIndex * 4;

      if (data[pixelIndex + 3] === 0) {
        continue;
      }

      let transparentNeighbors = 0;

      for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
        for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
          if (offsetX === 0 && offsetY === 0) continue;

          const neighborIndex = ((y + offsetY) * width + (x + offsetX)) * 4;

          if (data[neighborIndex + 3] === 0) {
            transparentNeighbors += 1;
          }
        }
      }

      if (
        transparentNeighbors >=
        Math.max(5, 7 - Math.round(normalizedStrength * 2))
      ) {
        resultData[pixelIndex + 3] = Math.min(
          resultData[pixelIndex + 3],
          Math.round(208 - normalizedStrength * 56),
        );
      } else if (
        transparentNeighbors >= Math.max(7, 8 - Math.round(normalizedStrength))
      ) {
        resultData[pixelIndex + 3] = 0;
      }
    }
  }

  imageData.data.set(resultData);
  ctx.putImageData(imageData, 0, 0);
  return canvas;
};

// ===== HÀM EXTRACT TEXT WITH POSITIONS (SỬ DỤNG SYMBOLS) =====
export const extractTextWithPositions = async (
  imageUrl: string,
  language: string = "eng",
) => {
  try {
    const worker = await getOCRWorker(language);
    const result = await worker.recognize(imageUrl);

    const data = result.data;

    // Lấy lines từ data
    const lines = (data as any).lines || [];
    const words = (data as any).words || [];

    const lineData = lines.map((line: any) => ({
      text: line.text || "",
      confidence: line.confidence || 0,
      bbox: {
        x0: line.bbox?.x0 || 0,
        y0: line.bbox?.y0 || 0,
        x1: line.bbox?.x1 || 0,
        y1: line.bbox?.y1 || 0,
      },
      width: (line.bbox?.x1 || 0) - (line.bbox?.x0 || 0),
      height: (line.bbox?.y1 || 0) - (line.bbox?.y0 || 0),
      words: (line.words || []).map((w: any) => w.text || ""),
    }));

    const wordData = words.map((word: any) => ({
      text: word.text || "",
      confidence: word.confidence || 0,
      bbox: {
        x0: word.bbox?.x0 || 0,
        y0: word.bbox?.y0 || 0,
        x1: word.bbox?.x1 || 0,
        y1: word.bbox?.y1 || 0,
      },
      width: (word.bbox?.x1 || 0) - (word.bbox?.x0 || 0),
      height: (word.bbox?.y1 || 0) - (word.bbox?.y0 || 0),
    }));

    const validLines = lineData.filter(
      (line: any) => line.text.trim().length > 0,
    );

    return {
      fullText: data.text || "",
      lines: validLines,
      words: wordData,
      confidence: data.confidence || 0,
      totalLines: validLines.length,
    };
  } catch (error) {
    console.error("OCR Error:", error);
    return null;
  }
};

export const deduplicateLensSegments = <
  T extends {
    text: string;
    boundingBox?: { pixelCoords: SelectionRect };
    box?: SelectionRect;
  },
>(
  rawSegments: T[],
): T[] => {
  const result: T[] = [];
  for (const seg of rawSegments) {
    const box = seg.boundingBox?.pixelCoords ?? seg.box;
    if (!box) {
      result.push(seg);
      continue;
    }
    const textNorm = seg.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!textNorm) continue;

    let isDuplicate = false;
    for (let i = 0; i < result.length; i++) {
      const existing = result[i];
      const exBox = existing.boundingBox?.pixelCoords ?? existing.box;
      if (!exBox) continue;
      const exTextNorm = existing.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

      const interLeft = Math.max(box.x, exBox.x);
      const interTop = Math.max(box.y, exBox.y);
      const interRight = Math.min(box.x + box.width, exBox.x + exBox.width);
      const interBottom = Math.min(box.y + box.height, exBox.y + exBox.height);
      const interW = Math.max(0, interRight - interLeft);
      const interH = Math.max(0, interBottom - interTop);
      const interArea = interW * interH;
      const area1 = box.width * box.height;
      const area2 = exBox.width * exBox.height;
      const minArea = Math.min(area1, area2);
      const overlapRatio = minArea > 0 ? interArea / minArea : 0;

      const centerDistX = Math.abs(box.x + box.width / 2 - (exBox.x + exBox.width / 2));
      const centerDistY = Math.abs(box.y + box.height / 2 - (exBox.y + exBox.height / 2));
      const closeLocation =
        centerDistY <= Math.max(18, Math.min(box.height, exBox.height) * 0.85) &&
        centerDistX <= Math.max(32, Math.min(box.width, exBox.width) * 0.6);

      const exactSameText = textNorm === exTextNorm;
      const subText = textNorm.includes(exTextNorm) || exTextNorm.includes(textNorm);

      if ((overlapRatio > 0.35 || closeLocation) && (exactSameText || subText)) {
        if (textNorm.length > exTextNorm.length || (exactSameText && area1 > area2)) {
          result[i] = seg;
        }
        isDuplicate = true;
        break;
      }
    }
    if (!isDuplicate) {
      result.push(seg);
    }
  }
  return result;
};

export const calculateOptimalFontSize = (
  text: string,
  width: number,
  height: number,
): number => {
  const clean = text.trim();
  if (!clean || width <= 0 || height <= 0) return 12;

  const words = clean.split(/\s+/).filter(Boolean);
  let bestSize = 8;

  for (let size = 36; size >= 8; size -= 1) {
    const charWidth = size * 0.52;
    const lineHeight = size * 1.15;
    const charsPerLine = Math.max(1, Math.floor(width / charWidth));

    let lines = 1;
    let currentLineLen = 0;
    for (const w of words) {
      if (currentLineLen + w.length > charsPerLine) {
        lines += 1;
        currentLineLen = w.length + 1;
      } else {
        currentLineLen += w.length + 1;
      }
    }
    const totalHeight = lines * lineHeight;
    if (
      totalHeight <= height &&
      (words.every((w) => w.length * charWidth <= width) || size <= 9)
    ) {
      bestSize = size;
      break;
    }
  }

  return Math.max(8, Math.min(36, bestSize));
};

export const resolveOverlayCollisions = (
  overlays: TranslationOverlay[],
): TranslationOverlay[] => {
  if (!overlays || overlays.length <= 1) return overlays || [];

  let list = overlays.map((o) => ({
    ...o,
    x: Math.round(o.x),
    y: Math.round(o.y),
    width: Math.round(o.width),
    height: Math.round(o.height),
    right: Math.round(o.x + o.width),
    bottom: Math.round(o.y + o.height),
  }));

  // Step 1: Deduplicate and merge heavily overlapping overlays (IoU > 0.35 or high overlapRatio)
  let merged = true;
  while (merged) {
    merged = false;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];

        const interLeft = Math.max(a.x, b.x);
        const interTop = Math.max(a.y, b.y);
        const interRight = Math.min(a.right, b.right);
        const interBottom = Math.min(a.bottom, b.bottom);
        const interW = Math.max(0, interRight - interLeft);
        const interH = Math.max(0, interBottom - interTop);
        const interArea = interW * interH;

        const areaA = a.width * a.height;
        const areaB = b.width * b.height;
        const minArea = Math.min(areaA, areaB);
        const unionArea = areaA + areaB - interArea;
        const iou = unionArea > 0 ? interArea / unionArea : 0;
        const overlapRatio = minArea > 0 ? interArea / minArea : 0;

        if (overlapRatio > 0.45 || iou > 0.35) {
          const normA = a.translatedText.trim().toLowerCase();
          const normB = b.translatedText.trim().toLowerCase();
          let combinedText = a.translatedText;
          if (normA.includes(normB)) {
            combinedText = a.translatedText;
          } else if (normB.includes(normA)) {
            combinedText = b.translatedText;
          } else {
            combinedText =
              a.y < b.y || (Math.abs(a.y - b.y) <= 10 && a.x < b.x)
                ? `${a.translatedText} ${b.translatedText}`
                : `${b.translatedText} ${a.translatedText}`;
          }

          combinedText = removeRepeatedPhrases(combinedText);

          const newX = Math.min(a.x, b.x);
          const newY = Math.min(a.y, b.y);
          const newRight = Math.max(a.right, b.right);
          const newBottom = Math.max(a.bottom, b.bottom);

          list[i] = {
            ...a,
            x: newX,
            y: newY,
            width: newRight - newX,
            height: newBottom - newY,
            right: newRight,
            bottom: newBottom,
            translatedText: combinedText,
            sentenceText: removeRepeatedPhrases(
              a.sentenceText.includes(b.sentenceText)
                ? a.sentenceText
                : `${a.sentenceText} ${b.sentenceText}`,
            ),
            ocrText: removeRepeatedPhrases(
              a.ocrText.includes(b.ocrText)
                ? a.ocrText
                : `${a.ocrText} ${b.ocrText}`,
            ),
            opaqueBackground: a.opaqueBackground || b.opaqueBackground,
          };
          list.splice(j, 1);
          merged = true;
          break;
        }
      }
      if (merged) break;
    }
  }

  // Step 2: Spatial collision avoidance for remaining overlays that touch or slightly overlap
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i];
      const b = list[j];

      const interLeft = Math.max(a.x, b.x);
      const interTop = Math.max(a.y, b.y);
      const interRight = Math.min(a.right, b.right);
      const interBottom = Math.min(a.bottom, b.bottom);
      const interW = Math.max(0, interRight - interLeft);
      const interH = Math.max(0, interBottom - interTop);

      if (interW > 0 && interH > 0) {
        if (interH <= interW) {
          // Primarily vertical overlap: separate vertically
          const [topBox, bottomBox] = a.y <= b.y ? [a, b] : [b, a];
          const splitY = Math.round((topBox.bottom + bottomBox.y) / 2);
          topBox.height = Math.max(12, splitY - topBox.y);
          topBox.bottom = topBox.y + topBox.height;
          bottomBox.height = Math.max(12, bottomBox.bottom - splitY);
          bottomBox.y = splitY;
        } else {
          // Primarily horizontal overlap: separate horizontally
          const [leftBox, rightBox] = a.x <= b.x ? [a, b] : [b, a];
          const splitX = Math.round((leftBox.right + rightBox.x) / 2);
          leftBox.width = Math.max(12, splitX - leftBox.x);
          leftBox.right = leftBox.x + leftBox.width;
          rightBox.width = Math.max(12, rightBox.right - splitX);
          rightBox.x = splitX;
        }
      }
    }
  }

  return list.map(({ right, bottom, ...rest }) => rest);
};
