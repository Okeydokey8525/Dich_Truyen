# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## What this is

Readora: a Next.js 16 (App Router, React 19, Tailwind 4, TypeScript strict) web app for reading and machine-translating manga (mainly JA/EN → VI). Users browse MangaDex / Rawkuma titles or upload their own pages; the app runs OCR on speech bubbles, translates the text, and paints the translation back onto a canvas. UI text and many code comments are in Vietnamese.

## Commands

```bash
npm run dev     # scripts/dev.mjs → `next dev -p 3000` (wrapper exists so more child processes can be added)
npm run build   # next build
npm run lint    # eslint (flat config: next core-web-vitals + typescript)
npx tsc --noEmit  # type check (no script for it)
```

There is no test suite. Verify changes by running the dev server and exercising the page/route.

Optional local RapidOCR backend (`/api/rapid-ocr`): needs a Python venv at `.venv-rapidocr/` (gitignored) with `rapidocr_onnxruntime` and `opencv-python`; the route shells out to `scripts/benchmark-rapidocr.py` with that venv's python.

## Collaboration and workflow

Shared repo `totorochibinvtt-prog/vps` (owner: Thành). Work happens per milestone on a branch → PR → Vercel preview → Thành merges; never push to `main` directly. The milestone plan and measurements live in `docs/KE_HOACH.md` and `docs/NHAT_KY.md` (Vietnamese); update them when a milestone changes. AI/model experiments live outside the repo in `C:\LeDucLuong\readora-lab\`.

`npm install` is run with `PUPPETEER_SKIP_DOWNLOAD=true` (local Puppeteer uses the installed Chrome/Edge). npm may report blocked install scripts (sharp, canvas, esbuild…); `next dev` works without them.

## ONNX models

The app loads `/models/comic-text-detector.onnx` (90 MB) and `/models/manga_panel_detector_fp32_1024.onnx` from `public/models/`, which is gitignored and `.vercelignore`d. Copies exist in the old build output `.open-next/assets/models/`. Production (readora.ddns.net) returns 404 for them, so production relies on Google Lens only; don't assume the detector runs there.

## Architecture

**Most logic is client-side.** `app/page.tsx` is a thin switch: it renders `components/MangaDexHome` and, when `?reader=1&url=…&chapter=…&prevId=…&nextId=…` is present, lazy-loads the reader `components/ReaderPage.tsx` (~1.5k lines) via `next/dynamic` so the home bundle stays small. Its state machine lives in the hook `components/useMangaTranslator.ts` (~3.7k lines): image list, selection regions, OCR, translation overlays, canvas rendering, export. The reader has two layouts (`readerLayout`, saved in localStorage `readora-reader-layout`): `strip` (default) renders every page as a lazy `<img>` in `components/LongStripReader.tsx` and translates the visible page + 2 ahead first, then keeps going through the rest of the chapter one page at a time; when a page image fails to load it re-requests the chapter's page list once (`handleStripImageError`, max 3 automatic tries per chapter) and shows a "Thử lại" button; `page` is the original single `<canvas>` in `components/PreviewCanvas.tsx`, used for manual region scans and editing translations. Overlay coordinates are in natural image pixels; `components/overlayLayout.ts` (`computeOverlayStyle`) maps them to screen position/font size for both layouts. Overlay/region shapes are in `components/types.ts`. `pipeline.md` sketches the OCR flow (select region → several image variants → multiple OCR attempts → clean + score → pick best → translate → render).

**OCR engines (selected in the hook):**
- Google Lens via `@rxliuli/chrome-lens-ocr` (browser).
- Tesseract.js (browser; `eng.traineddata` at repo root).
- ONNX models run with `onnxruntime-web` (WASM) from `public/models/` (gitignored, must be supplied locally): `comic-text-detector.onnx` for bubble detection, a manga panel detector.
- `/api/rapid-ocr` (server, Python RapidOCR) and `/api/ocr-extract` (server, uses `components/ocrUtils`).

The `next.config.ts` COOP/COEP headers (`same-origin` / `credentialless`) are required for WASM threads used by onnxruntime; don't remove them.

**Translation providers:**
- Server: `/api/translate-text` (streams results; providers `google-translate-api-x`, `google-translate-web`, `dictionary-minhqnd`, `translation-memory`). With `imageTranslation: true` (one request per speech bubble, 3 in parallel from the reader) it goes translation memory → api-x → Puppeteer web only on error; the Puppeteer path is serialized through one global queue (~2.5 s/text), so never make it the first choice. `/api/auto-translate` also exists. These routes use `lib/googleTranslate.ts` (`google-translate-api-x` with fallback), `lib/googleTranslateWeb.ts` (Puppeteer-scraped Google Translate), `lib/dictionary.ts` (term lookup + Vietnamese term verification), and `lib/translationMemory.ts` (sentence memory: shared Upstash Redis via `lib/sharedStore.ts` first, keys `tm:v1:<src>:<tgt>:<sha1>` with 180-day TTL; then the seed JSON `data/translation-memory.json`, which is only written locally when no Redis is configured). The reader sends a whole page in one request: `{ texts: [...], imageTranslation: true, context: true, series: <manga id> }` → `{ results: [...], names }`. With `context: true` (7A–7C) `lib/contextTranslate.ts` translates the page as one dialogue block ("- line" per line, split back by line, per-line fallback on mismatch), converts ALL-CAPS lines to sentence case first (Google translates caps badly), re-capitalises Latin words Google kept untranslated (proper names) and remembers them per series in Redis `nm:v1:<id>`; page results go to page memory `tp:v1` (never to sentence memory). If `GEMINI_API_KEY` is set, `lib/aiTranslate.ts` tries Gemini first (daily cap `AI_DAILY_LIMIT`, default 400, Redis counter `ai:v1:<day>`), falling back to Google.
- Whole-page cache: `/api/page-cache` (GET `?image=&target=`, POST `{image, target, width, height, overlays}`) stores overlay boxes + OCR text + translation per page in the same Redis (`pc:v2:<tgt>:<sha1(identity)>`, 90 days, SET NX so the first saved version wins; hits get `s-maxage=86400`). Page identity comes from `lib/pageCacheKey.ts` (MangaDex `/data/<hash>/<file>`, independent of the @Home node; Rawkuma host+path); user uploads are never cached. In `scanWithGGLens` (auto-translate path) the hook asks `components/pageCache.ts` first: on a hit with matching natural size it skips Lens and translation and only recomputes `sampleOverlayColors`/`eraseTextPatch` locally; after a complete translation (no failed bubble) it saves. Edits made in the editor are never written back.
- Client: `components/client*Translate*.ts` — Google from browser, Chrome built-in Translator API, and `@huggingface/transformers` pipelines (Hachimi, EnViT5) running in the browser.

**Manga sources:**
- `/api/mangadex` — MangaDex API proxy (search, categories, manga detail, chapter feed); cover URLs are rewritten to go through `/api/image-proxy`.
- `/api/rawkuma` — HTML scraping of rawkuma.net, falls back to MangaDex search.
- `/api/image-proxy` — host-allowlisted image proxy (`uploads.mangadex.org`, rawkuma CDNs). Add a host here when adding a source.
- `/api/fetch-manga` (and `/api/fetch-text`) — resolve chapter page images: MangaDex at-home API first, otherwise headless Chrome (`lib/launchBrowser.ts`), `maxDuration = 300`.

`lib/launchBrowser.ts`: on Vercel (`process.env.VERCEL`) uses `puppeteer-core` + `@sparticuz/chromium` (bin traced into those two routes via `outputFileTracingIncludes`); locally uses `puppeteer` with `PUPPETEER_EXECUTABLE_PATH` or an installed Chrome/Edge on Windows.

**Other pages:** `app/manga/[id]`, `app/titles/[category]`, `app/search`, `app/sources`, `app/support` (donations via `/api/payos/create-link`, PayOS), `about`, `privacy`, `robots.ts`, `sitemap.ts`, `app/tu-truyen` (library page).

**Reader options (client only):** `lib/readerPrefs.ts` stores width / page gap / background / translation font scale + font in localStorage `readora-reader-prefs-v1` (`useReaderPrefs()`); `components/ReaderSettingsPanel.tsx` edits them. They apply to the strip layout only: `LongStripReader` takes a `prefs` prop and passes `{ fontFamily, fontScale, fontWeight }` to `computeOverlayStyle` (optional 4th arg; the page/canvas layout keeps the defaults). The default "Truyện tranh" font is Patrick Hand via `next/font` in `lib/readerFonts.ts` (weight 400, `preload: false`); `LongStripReader` re-measures once `document.fonts.load` resolves. `computeOverlayStyle` never goes below ~1.6 % of the displayed page width (10–13 px × fontScale) and instead widens the box up to 30 % and then grows it vertically so text is not clipped. With `fitBubble: true` overlays that have `bubbleBox` are laid out inside it instead: `components/bubbleFit.ts` (`findBubbleInterior`) flood-fills same-colour background from the OCR text box (stopping at the bubble outline, the crop edge and other overlays' text boxes) and picks the rectangle containing the text centre that gives the largest estimated font for the translation; it runs in the browser for fresh scans and page-cache hits and is never written to the shared cache. `bubbleBox.shape` also stores the bubble's horizontal span per row; `layoutInShape` (in `overlayLayout.ts`) breaks the translation into lines whose widths follow that shape and is used when it gives a font at least as large as the rectangle; the pre-broken text is returned through the `overlayLines` WeakMap keyed by the returned style object (render `overlayLines.get(style) ?? overlay.translatedText`, style has `whiteSpace: 'pre'`). Both layouts use `fitBubble` (the editor only changes text, never moves an overlay). Font there goes from 1.3× the floor down to 9 px (phone), then grows vertically. Before translating, `components/sfxFilter.ts` (`classifyNonDialogue`, called in `translateGGResults` and on page-cache hits) drops non-dialogue text: ads/credits/chapter titles/watermarks (regex), CJK text whose script differs from the page's dominant script (leftover drawn SFX), onomatopoeia (JA/KO/ZH/EN word lists + repetition) and very large short words, the last two only when the ring around the text is not a flat background or the text is much larger than the page's usual dialogue; skipped items are logged as `[Readora lọc thoại]`. Light/dark (6A): `<html data-theme>` is set before paint by `THEME_INIT_SCRIPT` (`lib/themeScript.ts`) from localStorage `readora-theme` (absent = follow the OS); `components/ThemeToggle.tsx` in the shared header cycles Sáng → Tối → Theo máy via `lib/theme.ts`. The reader follows it too (6E): `useMangaTranslator` returns `theme` from `useResolvedTheme()` (`lib/theme.ts`), the strip layout derives its chrome from the reader background (`readerPrefs.background` `auto` = follow theme, default; `isLightReaderBackground`), and `LongStripReader` takes a `light` prop. Non-reader pages use role colours defined in `app/globals.css` (`bg-page`, `bg-surface`, `bg-surface-2`, `bg-chip`, `border-line*`, `text-ink*`, `text-muted*`, `bg-accent`, `text-accent-fg`…) instead of hex classes, and `dark:` follows `data-theme`; `ReaderPage`/`PreviewCanvas` still use hard-coded colours. Genres/rankings (6B): `lib/genres.ts` maps Vietnamese genre slugs to MangaDex tag UUIDs or demographics; `/api/mangadex?action=genre` serves `/the-loai/[slug]` (rendered by `MangaDexCategoryPage` with `genreSlug`), categories `top-week`/`top-month`/`top-rated` are follow/rating rankings (MangaDex has no view counts), the home response carries `top: {week, month, all}` with follows, and `action=recent-chapters` (called after the home page renders) gives each latest tile its 3 newest chapters. The header menu has Thể loại ▾ / Xếp hạng ▾ panels and Lịch sử / Theo dõi links to `/tu-truyen#lich-su|#theo-doi`. Advanced search (6C): `/search` keeps its filters in the URL (`q`, `genres`, `exclude`, `status`, `origin`, `sort`, `page`) and `/api/mangadex?action=search` maps them to MangaDex `includedTags[]`/`excludedTags[]`/`publicationDemographic[]`/`status[]`/`originalLanguage[]` (works without `q`); `action=detail` adds `follows`/`rating`, and `normalizeManga` returns `tagIds`/`demographic` so the manga page links known tags to `/the-loai/[slug]`. Recommendations (6E): the home "Đề xuất cho bạn" grid calls `/api/mangadex?action=recommend&seeds=<id:weight,...>` with seeds built from `useLibrary()` follows/history/read counts (`lib/recommend.ts`); the server builds a tag-taste profile from the seeds, fetches followed-count candidates with the top tags, scores tag overlap + origin + popularity, excludes known ids, diversifies by tag Jaccard and returns a `reason`; no seeds → `mode: trending`. The xl right column also shows "Truyện mới lên MangaDex" and "Thể loại nổi bật". Reader extras (6D): ← / → change chapter via `navigateWebtoonChapter` (ignored in inputs, with modifiers, or while a `<dialog>` is open); `components/ReportChapterDialog.tsx` posts to `/api/report`, which rate-limits per IP in memory and LPUSHes the report to Redis list `rp:v1` (last 1000, 180 days; log only without Redis). Dev builds record timings as `performance` measures named `readora-bubble`.

**Reading history / follows (client only):** `lib/library.ts` keeps history (manga → chapter + page), follows and read chapters in localStorage `readora-library-v1`, read through `useLibrary()` (`useSyncExternalStore`, empty server snapshot). The reader records progress; `&page=N` in the reader URL resumes at that page (both layouts). The layout choice is read through `useSyncExternalStore` (server snapshot `strip`) to avoid hydration mismatches. Used by `app/manga/[id]`, `components/ContinueReading` (home) and `/tu-truyen`. Shared header: `components/ReadoraHeaderWithSources`. Client analytics: `lib/analytics.ts` (`trackEvent`) + `components/AnalyticsTracker`; per-job request headers from `lib/clientRequestIdentity.ts`.

Path alias: `@/*` → repo root.

## Environment variables

`PAYOS_CLIENT_ID`, `PAYOS_API_KEY`, `PAYOS_CHECKSUM_KEY` (support/donation route), `KV_REST_API_URL` + `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL/TOKEN`; Upstash Redis shared cache, optional — without them the app behaves as before), `GEMINI_API_KEY` / `GEMINI_MODEL` / `AI_DAILY_LIMIT` (optional AI page translation, 7C), `NEXT_PUBLIC_SITE_URL`, `PUPPETEER_EXECUTABLE_PATH` (optional), `VERCEL` (set by the platform). `.env*` files are gitignored.

## Deployment

Two targets are configured:
- **Vercel** — primary assumption in code (`VERCEL` branch in `launchBrowser`, `.vercelignore`).
- **Cloudflare Workers via OpenNext** — `open-next.config.ts`, `wrangler.jsonc` (worker name `fe`, `nodejs_compat`). Build output `.open-next/` is gitignored (regenerated by the OpenNext build). Puppeteer, the Python RapidOCR route and the filesystem translation memory will not work on Workers.
