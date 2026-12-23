// app/api/fetch-manga/route.ts
import { NextRequest, NextResponse } from "next/server";
import { launchBrowser } from "@/lib/launchBrowser";
import { rateLimit, tooManyRequests } from "@/lib/abuseGuard";

export const maxDuration = 300;

// MangaDex trả trang HTML thay vì JSON khi đang bảo trì hoặc chặn máy chủ gọi tới.
const MANGADEX_NOT_JSON = "MangaDex đang lỗi hoặc tạm chặn máy chủ của web, vui lòng thử lại sau ít phút.";
const MANGADEX_NO_PAGES = "Chương này không có ảnh trên MangaDex (chương chỉ đọc ở web khác). Hãy chọn chương khác.";
const FRIENDLY_ERRORS: Record<string, number> = { [MANGADEX_NOT_JSON]: 503, [MANGADEX_NO_PAGES]: 404 };

const toImageProxyUrl = (imageUrl: string) =>
  `/api/image-proxy?url=${encodeURIComponent(imageUrl)}`;

const fetchMangaDexChapterImages = async (chapterUrl: string) => {
  const chapterId = new URL(chapterUrl).pathname.match(
    /\/chapter\/([0-9a-f-]{36})(?:\/|$)/i,
  )?.[1];
  if (!chapterId) throw new Error("Không tìm thấy mã chapter MangaDex");

  // Ưu tiên HTTP fetch trực tiếp: nhẹ hơn Puppeteer và tránh lỗi đóng kết nối
  // HTTP/2 của Chromium khi MangaDex thay đổi cách phục vụ endpoint.
  try {
    let apiResponse: Response | null = null;
    let lastError: unknown;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        apiResponse = await fetch(
      `https://api.mangadex.org/at-home/server/${chapterId}`,
      {
        headers: {
          Accept: "application/json",
          "User-Agent": "Readora/1.0 (+https://readora.ddns.net)",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
        );
        if (apiResponse.ok) break;
        lastError = new Error(`MangaDex API status ${apiResponse.status}`);
      } catch (error) {
        lastError = error;
      }
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 400));
    }
    if (!apiResponse) throw lastError instanceof Error ? lastError : new Error("MangaDex API unavailable");
    if (!apiResponse.ok) throw new Error(`MangaDex API lỗi (${apiResponse.status})`);
    if (!(apiResponse.headers.get("content-type") || "").includes("json")) throw new Error(MANGADEX_NOT_JSON);
    const data = await apiResponse.json() as {
      baseUrl?: string;
      chapter?: { hash?: string; data?: string[] };
    };
    const baseUrl = data.baseUrl;
    const hash = data.chapter?.hash;
    const pages = data.chapter?.data;
    // API trả "ok" nhưng không có trang: chương link ngoài (đọc ở web khác), Chrome ẩn cũng không lấy được.
    if (baseUrl && !hash && !pages?.length) throw new Error(MANGADEX_NO_PAGES);
    if (!baseUrl || !hash || !pages?.length) throw new Error("MangaDex không trả về danh sách trang");

    // Trả về link ảnh (qua /api/image-proxy, cùng origin nên canvas/OCR đọc được)
    // thay vì tải cả chương rồi gói base64: trình duyệt hiện được trang đầu ngay,
    // các trang sau tải dần, và CDN cache được từng ảnh.
    return pages.map(
      (pageName) => toImageProxyUrl(`${baseUrl}/data/${hash}/${encodeURIComponent(pageName)}`),
    );
  } catch (error) {
    if (error instanceof Error && error.message === MANGADEX_NO_PAGES) throw error;
    console.warn("MangaDex HTTP fetch failed; dùng Puppeteer fallback:", error);
  }

  const browser = await launchBrowser();

  try {
    const page = await browser.newPage();
    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
    );
    const chapterId = new URL(chapterUrl).pathname.match(
      /\/chapter\/([0-9a-f-]{36})(?:\/|$)/i,
    )?.[1];
    if (!chapterId) throw new Error("Không tìm thấy mã chapter MangaDex");

    // Mở endpoint bằng Chromium thay vì trang chapter. Trang chapter thường
    // bị MangaDex đóng kết nối với headless browser, còn endpoint trả JSON ổn
    // định hơn và không cần cuộn/lazy-load.
    const apiResponse = await page.goto(
      `https://api.mangadex.org/at-home/server/${chapterId}`,
      {
        waitUntil: "domcontentloaded",
        timeout: 45_000,
      },
    );
    if (!apiResponse || !apiResponse.ok()) {
      throw new Error(`MangaDex API lỗi (${apiResponse?.status() ?? "không phản hồi"})`);
    }
    if (!(apiResponse.headers()["content-type"] || "").includes("json")) throw new Error(MANGADEX_NOT_JSON);

    const apiData = await apiResponse.json() as {
      baseUrl?: string;
      chapter?: { hash?: string; data?: string[] };
    };
    const baseUrl = apiData.baseUrl;
    const hash = apiData.chapter?.hash;
    const pages = apiData.chapter?.data;
    if (!baseUrl || !hash || !pages?.length) {
      throw new Error("MangaDex không trả về danh sách trang");
    }

    const imageUrls = pages.map(
      (pageName) => `${baseUrl}/data/${hash}/${encodeURIComponent(pageName)}`,
    );

    /*
    await page.goto(chapterUrl, {
      waitUntil: "domcontentloaded",
      timeout: 45_000,
    });

    await page.evaluate(async () => {
      for (let index = 0; index < 30; index += 1) {
        window.scrollTo(0, document.body.scrollHeight);
        await new Promise((resolve) => setTimeout(resolve, 400));
      }
      window.scrollTo(0, 0);
    });

    const imageUrls = await page.evaluate(() => {
      const urls = new Set<string>();
      document.querySelectorAll("img").forEach((image) => {
        const candidates = [
          image.currentSrc,
          image.getAttribute("src"),
          image.getAttribute("data-src"),
          image.getAttribute("data-original"),
        ];
        candidates.forEach((candidate) => {
          if (
            candidate &&
            candidate.startsWith("http") &&
            /(?:uploads\.mangadex\.org|mangadex\.org)/i.test(candidate) &&
            /\.(?:jpg|jpeg|png|webp)(?:[?#].*)?$/i.test(candidate)
          ) {
            urls.add(candidate);
          }
        });
      });
      return [...urls];
    });
    */

    const images = [];
    for (const imageUrl of imageUrls) {
      try {
        const response = await page.goto(imageUrl, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });
        if (!response || !response.ok()) continue;
        const contentType = response.headers()["content-type"] || "image/jpeg";
        if (!contentType.startsWith("image/")) continue;
        const buffer = await response.buffer();
        images.push(`data:${contentType};base64,${buffer.toString("base64")}`);
      } catch (error) {
        console.error("Failed to fetch MangaDex page image:", imageUrl, error);
      }
    }

    return images;
  } finally {
    await browser.close();
  }
};

type MangaDexChapterNavigation = {
  previousUrl?: string;
  nextUrl?: string;
  chapter?: string;
};

const fetchMangaDexChapterNavigation = async (chapterId: string): Promise<MangaDexChapterNavigation> => {
  try {
    const currentResponse = await fetch(`https://api.mangadex.org/chapter/${chapterId}?includes[]=manga`, {
      headers: { Accept: "application/json", "User-Agent": "Readora/1.0" }, cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (!currentResponse.ok) return {};
    const currentData = await currentResponse.json() as { data?: { attributes?: { chapter?: string | null; translatedLanguage?: string }; relationships?: Array<{ type?: string; id?: string }> } };
    const current = currentData.data;
    const mangaId = current?.relationships?.find((relationship) => relationship.type === "manga")?.id;
    if (!mangaId) return { chapter: current?.attributes?.chapter ?? undefined };

    const params = new URLSearchParams({ limit: "500", "order[chapter]": "asc", "order[volume]": "asc" });
    params.append("manga[]", mangaId);
    if (current.attributes?.translatedLanguage) params.append("translatedLanguage[]", current.attributes.translatedLanguage);
    const feedResponse = await fetch(`https://api.mangadex.org/chapter?${params.toString()}`, {
      headers: { Accept: "application/json", "User-Agent": "Readora/1.0" }, cache: "no-store", signal: AbortSignal.timeout(15_000),
    });
    if (!feedResponse.ok) return { chapter: current.attributes?.chapter ?? undefined };
    const feedData = await feedResponse.json() as { data?: Array<{ id: string; attributes?: { chapter?: string | null; pages?: number; externalUrl?: string | null } }> };
    // Bỏ chương link ngoài (0 trang) để nút chương trước/sau không dẫn tới chương không đọc được.
    const chapters = (feedData.data ?? []).filter((chapter) =>
      chapter.id === chapterId || (!chapter.attributes?.externalUrl && (chapter.attributes?.pages ?? 0) > 0));
    const currentIndex = chapters.findIndex((chapter) => chapter.id === chapterId);
    const toUrl = (id?: string) => id ? `https://mangadex.org/chapter/${id}` : undefined;
    return {
      chapter: current.attributes?.chapter ?? undefined,
      previousUrl: toUrl(currentIndex > 0 ? chapters[currentIndex - 1]?.id : undefined),
      nextUrl: toUrl(currentIndex >= 0 ? chapters[currentIndex + 1]?.id : undefined),
    };
  } catch (error) {
    console.warn("Không lấy được danh sách chapter MangaDex:", error);
    return {};
  }
};

const isHostOf = (hostname: string, domain: string) =>
  hostname === domain || hostname.endsWith(`.${domain}`);

const normalizeExternalReaderUrl = (input: string) => {
  const parsed = new URL(input);
  return parsed.toString();
};

const fetchHentaiEraBatch = async (galleryUrl: string, start: number, limit: number) => {
  const galleryId = new URL(galleryUrl).pathname.match(/^\/gallery\/(\d+)\/?$/i)?.[1];
  if (!galleryId) return { images: [] as string[], hasMore: false };

  const indexes = Array.from({ length: limit }, (_, offset) => start + offset + 1);
  const browser = await launchBrowser();
  try {
    const workerCount = Math.min(8, indexes.length);
    const pages = await Promise.all(Array.from({ length: workerCount }, () => browser.newPage()));
    const imageUrls: Array<string | null> = Array(indexes.length).fill(null);
    let cursor = 0;
    await Promise.all(pages.map(async (page) => {
      await page.setUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36");
      while (cursor < indexes.length) {
        const offset = cursor++;
        const imageIndex = indexes[offset];
        try {
          await page.goto(`https://hentaiera.com/view/${galleryId}/${imageIndex}/`, {
            waitUntil: "domcontentloaded",
            timeout: 20_000,
          });
          await new Promise((resolve) => setTimeout(resolve, 150));
          imageUrls[offset] = await page.evaluate(() => Array.from(document.querySelectorAll<HTMLImageElement>("img"))
            .map((image) => image.currentSrc || image.getAttribute("data-src") || image.getAttribute("data-original") || image.src)
            .find((src) => src.startsWith("http") && /\.(?:jpe?g|png|webp|avif)(?:[?#]|$)/i.test(src) && !/logo|icon|avatar|banner|advert|social|comment/i.test(src)) || null);
        } catch {
          imageUrls[offset] = null;
        }
      }
      await page.close().catch(() => undefined);
    }));

    const images = (await Promise.all(imageUrls.map(async (imageUrl) => {
      if (!imageUrl) return null;
      try {
        const response = await fetch(imageUrl, {
          headers: { Accept: "image/avif,image/webp,image/*", Referer: galleryUrl, "User-Agent": "Readora/1.0" },
          cache: "no-store",
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
        const contentType = response.headers.get("content-type") || "image/jpeg";
        return `data:${contentType};base64,${Buffer.from(await response.arrayBuffer()).toString("base64")}`;
      } catch {
        return null;
      }
    }))).filter((image): image is string => Boolean(image));

    return { images, hasMore: images.length === limit };
  } finally {
    await browser.close();
  }
};

const fetchHitomiGalleryImages = async (readerUrl: string) => {
  const pathname = new URL(readerUrl).pathname;
  const galleryId = pathname.match(/(?:^|[-/])(\d+)(?:\.html)?\/?$/i)?.[1];
  if (!galleryId) return [];

  const metadataResponse = await fetch(`https://ltn.hitomi.la/galleries/${galleryId}.js`, {
    headers: { Accept: 'application/javascript,text/javascript,*/*', 'User-Agent': 'Readora/1.0' },
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  });
  if (!metadataResponse.ok) return [];
  const metadataText = await metadataResponse.text();
  const jsonText = metadataText
    .replace(/^\s*(?:var\s+)?galleryinfo\s*=\s*/i, '')
    .replace(/;\s*$/, '')
    .trim();

  let metadata: { files?: Array<{ name?: string; hash?: string; haswebp?: number; hasavif?: number }> };
  try {
    const parsed = JSON.parse(jsonText) as { files?: Array<{ name?: string; hash?: string; haswebp?: number; hasavif?: number }> } | Array<{ name?: string; hash?: string; haswebp?: number; hasavif?: number }>;
    metadata = Array.isArray(parsed) ? { files: parsed } : parsed;
  } catch {
    return [];
  }

  const fullPathFromHash = (hash: string) => hash.length < 3
    ? hash
    : `${hash.slice(-1)}/${hash.slice(-3, -1)}/${hash}`;
  const files = (metadata.files ?? []).filter((file) => file.hash && file.name);
  const images = await Promise.all(files.map(async (file) => {
    const extension = file.hasavif === 1 ? 'avif' : file.haswebp === 1 ? 'webp' : file.name!.split('.').pop() || 'jpg';
    const directory = extension === 'webp' || extension === 'avif' ? extension : 'images';
    const imageUrl = `https://a.hitomi.la/${directory}/${fullPathFromHash(file.hash!)}.${extension}`;
    try {
      const response = await fetch(imageUrl, {
        headers: { Accept: 'image/avif,image/webp,image/*', Referer: readerUrl, 'User-Agent': 'Readora/1.0' },
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) return null;
      const contentType = response.headers.get('content-type') || 'image/jpeg';
      return `data:${contentType};base64,${Buffer.from(await response.arrayBuffer()).toString('base64')}`;
    } catch {
      return null;
    }
  }));
  return images.filter((image): image is string => Boolean(image));
};

// Đợt 16: mở chương, tải thêm ảnh, dịch trước chương sau, thử lại: người đọc thật dưới 15 lần/phút.
const FETCHES_PER_MINUTE = 30;

export async function POST(request: NextRequest) {
  const limit = await rateLimit(request, "fetch-manga", FETCHES_PER_MINUTE);
  if (!limit.ok) return tooManyRequests(limit.retryAfter);
  try {
    const body = await request.json() as { url?: string; start?: number; limit?: number };
    const url = body.url;
    const batchStart = Number.isInteger(body.start) && (body.start ?? 0) >= 0 ? body.start ?? 0 : 0;
    const batchLimit = Math.max(1, Math.min(50, Number.isInteger(body.limit) ? body.limit ?? 3 : 3));

    if (!url) {
      return NextResponse.json({ error: "URL is required" }, { status: 400 });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      return NextResponse.json({ error: "URL không hợp lệ" }, { status: 400 });
    }

    const normalizedUrl = normalizeExternalReaderUrl(parsedUrl.toString());
    parsedUrl = new URL(normalizedUrl);

    if (isHostOf(parsedUrl.hostname, "hentaiera.com") && /^\/gallery\/\d+\/?$/i.test(parsedUrl.pathname)) {
      // Lấy thêm một trang để biết chương hiện tại còn chương kế hay không,
      // nhưng chỉ trả về đúng tối đa 50 ảnh cho UI.
      const batch = await fetchHentaiEraBatch(parsedUrl.toString(), batchStart, batchLimit + 1);
      if (!batch.images.length) {
        return NextResponse.json({ error: "Không lấy được ảnh của batch hiện tại" }, { status: 404 });
      }
      return NextResponse.json({
        success: true,
        images: batch.images.slice(0, batchLimit),
        total: null,
        start: batchStart,
        hasMore: batch.images.length > batchLimit,
      });
    }

    const isSupportedUrl =
      parsedUrl.protocol === "https:" &&
      [
        "webtoons.com",
        "bookwalker.com",
        "mangaplus.shueisha.co.jp",
        "mangadex.org",
        "hentaiera.com",
        "hitomi.la",
      ].some(
        (domain) =>
          parsedUrl.hostname === domain ||
          parsedUrl.hostname.endsWith(`.${domain}`),
      );

    if (!isSupportedUrl) {
      return NextResponse.json(
        {
          error:
            "Hiện chỉ hỗ trợ link từ Webtoon, MangaDex, BookWalker và Manga Plus",
        },
        { status: 400 },
      );
    }

    if (
      parsedUrl.hostname === "mangadex.org" ||
      parsedUrl.hostname.endsWith(".mangadex.org")
    ) {
      const chapterId = parsedUrl.pathname.match(
        /\/chapter\/([0-9a-f-]{36})(?:\/|$)/i,
      )?.[1];

      if (!chapterId) {
        return NextResponse.json(
          { error: "Không tìm thấy mã chapter MangaDex trong URL" },
          { status: 400 },
        );
      }

      // Lấy danh sách ảnh và chương trước/sau song song thay vì lần lượt.
      const [validImages, chapterNavigation] = await Promise.all([
        fetchMangaDexChapterImages(parsedUrl.toString()),
        fetchMangaDexChapterNavigation(chapterId),
      ]);

      if (validImages.length === 0) {
        return NextResponse.json(
          {
            error:
              "MangaDex không trả về ảnh. Hãy bật Traffic and DNS (HTTPS) trước khi thử lại.",
          },
          { status: 502 },
        );
      }

      return NextResponse.json({
        success: true,
        images: validImages,
        total: validImages.length,
        chapterNavigation,
      });
    }

    if (isHostOf(parsedUrl.hostname, "hitomi.la")) {
      const hitomiImages = await fetchHitomiGalleryImages(parsedUrl.toString());
      if (hitomiImages.length > 0) {
        return NextResponse.json({ success: true, images: hitomiImages, total: hitomiImages.length });
      }
    }

    const browser = await launchBrowser();

    const page = await browser.newPage();

    await page.setUserAgent(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    );
    await page.setExtraHTTPHeaders({
      "Accept-Language": "en-US,en;q=0.9",
    });

    await page.goto(parsedUrl.toString(), {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });

    await new Promise((resolve) => setTimeout(resolve, 5000));

    // Đợi ảnh load
    await page
      .waitForSelector(
        isHostOf(parsedUrl.hostname, "hentaiera.com") || isHostOf(parsedUrl.hostname, "hitomi.la")
          ? "img, picture img, [data-src]"
          : 'img._images, img[src^="blob:"]',
        { timeout: 15000 },
      )
      .catch(() => {});

    const isWebtoon =
      parsedUrl.hostname === "webtoons.com" ||
      parsedUrl.hostname.endsWith(".webtoons.com");
    const isHentaiEra = isHostOf(parsedUrl.hostname, "hentaiera.com");

    // Webtoon lazy-loads chapter images as the reader is scrolled. Keep this
    // branch separate from BookWalker/Manga Plus so unrelated page images are
    // never mixed into the result.
    if (isWebtoon) {
      await page.evaluate(async () => {
        let lastHeight = 0;
        for (let index = 0; index < 40; index += 1) {
          window.scrollTo(0, document.body.scrollHeight);
          await new Promise((resolve) => setTimeout(resolve, 350));
          const height = document.body.scrollHeight;
          if (height === lastHeight) break;
          lastHeight = height;
        }
        window.scrollTo(0, 0);
      });
    }

    let hentaieraCollectedImages: string[] | null = null;
    if (isHentaiEra) {
      const galleryId = parsedUrl.pathname.match(/^\/gallery\/(\d+)\/?$/i)?.[1];
      if (galleryId) {
        // Gallery không phải một ảnh: mỗi ảnh có một URL view riêng.
        // Lấy toàn bộ link view rồi mở lần lượt để tránh phụ thuộc lazy-load.
        const viewUrls = await page.evaluate((id) => {
          const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[href]'))
            .map((anchor) => anchor.href)
            .filter((href) => new RegExp(`/view/${id}/\\d+/?$`, 'i').test(href));
          return Array.from(new Set(links)).sort((a, b) => {
            const pageA = Number(new URL(a).pathname.match(/\/(\d+)\/?$/)?.[1] || 0);
            const pageB = Number(new URL(b).pathname.match(/\/(\d+)\/?$/)?.[1] || 0);
            return pageA - pageB;
          });
        }, galleryId);

        const workerCount = 8;
        const workers = await Promise.all(Array.from({ length: workerCount }, () => browser.newPage()));
        const collectedByIndex = new Map<number, string>();
        let emptyBatches = 0;
        for (let batchStart = 1; batchStart <= 1000 && emptyBatches < 2; batchStart += 40) {
          const indexes = Array.from({ length: 40 }, (_, offset) => batchStart + offset);
          const results = await Promise.all(indexes.map(async (imageIndex, offset) => {
            const worker = workers[offset % workerCount];
            try {
              await worker.goto(`https://hentaiera.com/view/${galleryId}/${imageIndex}/`, { waitUntil: 'domcontentloaded', timeout: 15_000 });
              await new Promise((resolve) => setTimeout(resolve, 180));
              const imageUrl = await worker.evaluate(() => Array.from(document.querySelectorAll<HTMLImageElement>('img'))
                .map((image) => image.currentSrc || image.getAttribute('data-src') || image.getAttribute('data-original') || image.src)
                .find((src) => src.startsWith('http') && /\.(?:jpe?g|png|webp|avif)(?:[?#]|$)/i.test(src) && !/logo|icon|avatar|banner|advert|social|comment/i.test(src)) || null);
              return { imageIndex, imageUrl };
            } catch {
              return { imageIndex, imageUrl: null };
            }
          }));
          const foundInBatch = results.filter((result) => result.imageUrl);
          for (const result of foundInBatch) collectedByIndex.set(result.imageIndex, result.imageUrl!);
          emptyBatches = foundInBatch.length === 0 ? emptyBatches + 1 : 0;
        }
        await Promise.all(workers.map((worker) => worker.close().catch(() => undefined)));
        const collectedViewImages = [...collectedByIndex.entries()]
          .sort(([a], [b]) => a - b)
          .map(([, imageUrl]) => imageUrl);

        hentaieraCollectedImages = Array.from(new Set(collectedViewImages));
      } else {
        // Một URL view là đúng một ảnh.
        hentaieraCollectedImages = await page.evaluate(() => {
          const candidates = Array.from(document.querySelectorAll<HTMLImageElement>('img'))
            .map((image) => image.currentSrc || image.getAttribute('data-src') || image.getAttribute('data-original') || image.src)
            .filter((src) => src.startsWith('http'))
            .filter((src) => !/logo|icon|avatar|banner|advert|social|comment/i.test(src));
          return Array.from(new Set(candidates.filter((src) => /\.(?:jpe?g|png|webp|avif)(?:[?#]|$)/i.test(src) || src.includes('/image'))));
        });
      }
    }

    // LẤY URL ẢNH TỪ CLASS _images
    const imageUrls = await page.evaluate(() => {
      const urls: string[] = [];

      // Lấy tất cả ảnh có class "_images"
      const imgs = document.querySelectorAll("img._images");

      imgs.forEach((img) => {
        const src =
          img.getAttribute("data-url") || img.getAttribute("src") || "";
        if (src && src.startsWith("http")) {
          urls.push(src);
        }
      });

      // Lọc bỏ trùng lặp URL
      return Array.from(new Set(urls));
    });

    let imageSources = await page.evaluate(async () => {
      const imgs = Array.from(document.querySelectorAll("img"));
      const sources: string[] = [];

      for (const img of imgs) {
        const src =
          img.getAttribute("data-url") ||
          img.getAttribute("data-src") ||
          img.getAttribute("data-original") ||
          img.getAttribute("src") ||
          "";
        const isLargeImage =
          img.naturalWidth >= 300 && img.naturalHeight >= 300;

        if (src.startsWith("blob:") && (img.alt.toLowerCase().startsWith("page") || isLargeImage)) {
          try {
            const response = await fetch(src);
            const blob = await response.blob();
            const dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result as string);
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(blob);
            });
            sources.push(dataUrl);
          } catch {
            // The blob may have expired before it was read.
          }
        } else if (
          src.startsWith("http") &&
          img.naturalWidth >= 300 &&
          img.naturalHeight >= 500 &&
          !/logo|icon|avatar|banner|advert|store|app[-_]?download|social/i.test(src)
        ) {
          sources.push(src);
        }
      }

      // Manga Plus may render a page into a canvas instead of an img tag.
      for (const canvas of Array.from(document.querySelectorAll("canvas"))) {
        if (
          canvas.width < 300 ||
          canvas.height < 500 ||
          canvas.height / canvas.width < 1.1
        ) continue;

        try {
          sources.push(canvas.toDataURL("image/png"));
        } catch {
          // A cross-origin canvas cannot be exported.
        }
      }

      return Array.from(new Set(sources));
    });
    if (hentaieraCollectedImages) imageSources = hentaieraCollectedImages;

    if (isWebtoon) {
      imageSources = await page.evaluate(() => {
        const urls = Array.from(document.querySelectorAll("img._images"))
          .map((img) =>
            img.getAttribute("data-url") ||
            img.getAttribute("data-src") ||
            img.getAttribute("src") ||
            "",
          )
          .filter((src) => src.startsWith("http"));

        return Array.from(new Set(urls));
      });
    }

    if (isHentaiEra && !hentaieraCollectedImages) {
      imageSources = await page.evaluate(() => {
        const candidates = Array.from(document.querySelectorAll('img, picture source'))
          .map((element) =>
            element.getAttribute('data-src') ||
            element.getAttribute('data-original') ||
            element.getAttribute('data-url') ||
            element.getAttribute('src') ||
            element.getAttribute('srcset')?.split(',')[0]?.trim().split(' ')[0] ||
            '',
          )
          .filter((src) => src.startsWith('http'))
          .filter((src) => !/logo|icon|avatar|banner|advert|social|comment/i.test(src));
        return Array.from(new Set(candidates));
      });
    }

    // BookWalker only keeps the current page as a blob image. Moving the
    // reader with the wheel creates the next blob, so capture each page in
    // sequence instead of reading the DOM only once.
    if (parsedUrl.hostname === "bookwalker.com" || parsedUrl.hostname.endsWith(".bookwalker.com")) {
      const bookWalkerSources: string[] = [];
      const seenSources = new Set<string>();
      let actionIndex = 0;

      const directBookWalkerSources = await page.evaluate(async () => {
        const pageNodes = Array.from(
          document.querySelectorAll<HTMLElement>("[data-href][data-page-number]"),
        )
          .map((node) => ({
            href: node.dataset.href || "",
            pageNumber: Number(node.dataset.pageNumber || 0),
          }))
          .filter((item) => item.href)
          .sort((a, b) => a.pageNumber - b.pageNumber);

        const resourceTemplate = performance
          .getEntriesByType("resource")
          .map((entry) => entry.name)
          .find((resourceUrl) => /\/h1280\/[^?]+\.webp(?:\?|$)/i.test(resourceUrl));

        const downloadedSources = await Promise.all(
          pageNodes.map(async (pageNode) => {
            try {
              const rootRelativeHref = `/${pageNode.href.replace(/^\/+/, "")}`;
              const imageUrl = resourceTemplate
                ? resourceTemplate.replace(/h1280\/[^?]+/i, pageNode.href)
                : new URL(rootRelativeHref, window.location.origin).href;
              const response = await fetch(imageUrl);
              if (!response.ok) return null;

              const blob = await response.blob();
              if (!blob.type.startsWith("image/")) return null;

              return await new Promise<string>((resolve, reject) => {
                const reader = new FileReader();
                reader.onloadend = () => resolve(reader.result as string);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
              });
            } catch {
              return null;
            }
          }),
        );

        return downloadedSources.filter(
          (source): source is string => source !== null,
        );
      });

      const readerPoint = await page.evaluate(() => {
        const image = Array.from(document.querySelectorAll("img")).find((candidate) =>
          (candidate.getAttribute("src") || "").startsWith("blob:"),
        );
        const rect = image?.getBoundingClientRect();
        return rect
          ? { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
          : { x: 960, y: 540 };
      });
      await page.mouse.move(readerPoint.x, readerPoint.y);

      for (let pageIndex = 0; pageIndex < 50 && directBookWalkerSources.length < 2; pageIndex += 1) {
        const currentSource = await page.evaluate(async () => {
          const image = Array.from(document.querySelectorAll("img"))
            .find((candidate) => {
              const src = candidate.getAttribute("src") || "";
              return (
                src.startsWith("blob:") &&
                (candidate.alt.toLowerCase().startsWith("page") ||
                  (candidate.naturalWidth >= 300 && candidate.naturalHeight >= 300))
              );
            });

          if (!image) return null;

          try {
            const response = await fetch(image.src);
            const blob = await response.blob();
            return await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(reader.result as string);
              reader.onerror = () => reject(reader.error);
              reader.readAsDataURL(blob);
            });
          } catch {
            return null;
          }
        });

        if (!currentSource) break;

        if (seenSources.has(currentSource)) {
          const actions = [
            () => page.mouse.wheel({ deltaY: 800 }),
            () => page.mouse.wheel({ deltaY: -800 }),
            () => page.mouse.wheel({ deltaX: -800 }),
            () => page.keyboard.press("ArrowLeft"),
            () => page.keyboard.press("ArrowRight"),
          ];

          if (actionIndex < actions.length) {
            await actions[actionIndex]();
            actionIndex += 1;
            await new Promise((resolve) => setTimeout(resolve, 900));
            continue;
          }

          break;
        }

        seenSources.add(currentSource);
        bookWalkerSources.push(currentSource);

        actionIndex = 0;
        await page.mouse.wheel({ deltaY: 800 });
        await new Promise((resolve) => setTimeout(resolve, 600));
      }

      imageSources =
        directBookWalkerSources.length > 1
          ? directBookWalkerSources
          : bookWalkerSources;
    }

    if (
      parsedUrl.hostname === "mangaplus.shueisha.co.jp" ||
      parsedUrl.hostname.endsWith(".mangaplus.shueisha.co.jp")
    ) {
      const mangaPlusSources = [...imageSources];
      const seenSources = new Set(mangaPlusSources);
      let idleScrolls = 0;

      await page.mouse.move(960, 540);

      for (let scrollIndex = 0; scrollIndex < 50; scrollIndex += 1) {
        await page.mouse.wheel({ deltaY: 900 });
        await new Promise((resolve) => setTimeout(resolve, 700));

        const newlyRenderedSources = await page.evaluate(() => {
          const sources: string[] = [];

          for (const img of Array.from(document.querySelectorAll("img"))) {
            const src =
              img.getAttribute("data-src") ||
              img.getAttribute("src") ||
              "";
            if (
              src.startsWith("http") &&
              img.naturalWidth >= 300 &&
              img.naturalHeight >= 500 &&
              !/logo|icon|avatar|banner|advert|store|app[-_]?download|social/i.test(src)
            ) {
              sources.push(src);
            }
          }

          for (const canvas of Array.from(document.querySelectorAll("canvas"))) {
            if (
              canvas.width < 300 ||
              canvas.height < 500 ||
              canvas.height / canvas.width < 1.1
            ) continue;
            try {
              sources.push(canvas.toDataURL("image/png"));
            } catch {
              // Ignore canvases that are protected by cross-origin rules.
            }
          }

          return Array.from(new Set(sources));
        });

        let added = 0;
        for (const source of newlyRenderedSources) {
          if (!seenSources.has(source)) {
            seenSources.add(source);
            mangaPlusSources.push(source);
            added += 1;
          }
        }

        idleScrolls = added === 0 ? idleScrolls + 1 : 0;
        if (idleScrolls >= 3) break;
      }

      imageSources = mangaPlusSources;
    }

    await browser.close();

    if (imageSources.length === 0) {
      return NextResponse.json(
        {
          error: "Không tìm thấy ảnh truyện",
        },
        { status: 404 },
      );
    }

    // Tải ảnh từ server và chuyển thành base64
    const imagesBase64 = await Promise.all(
      imageSources.slice(batchStart, batchStart + batchLimit).map(async (imgUrl) => {
        try {
          if (imgUrl.startsWith("data:")) {
            return imgUrl;
          }

          const response = await fetch(imgUrl, {
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
              Referer: url,
            },
          });
          if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) {
            return null;
          }
          const buffer = await response.arrayBuffer();
          const base64 = Buffer.from(buffer).toString("base64");
          const contentType =
            response.headers.get("content-type") || "image/jpeg";
          return `data:${contentType};base64,${base64}`;
        } catch (err) {
          console.error("Failed to fetch:", imgUrl);
          return null;
        }
      }),
    );

    const validImages = imagesBase64.filter((img) => img !== null);

    return NextResponse.json({
      success: true,
      images: validImages,
      total: imageSources.length,
      start: batchStart,
      hasMore: batchStart + validImages.length < imageSources.length,
    });
  } catch (error) {
    console.error("Error:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error && FRIENDLY_ERRORS[error.message]
            ? error.message
            : "Không thể lấy ảnh: " + (error instanceof Error ? error.message : "Lỗi không xác định"),
      },
      { status: (error instanceof Error && FRIENDLY_ERRORS[error.message]) || 500 },
    );
  }
}
