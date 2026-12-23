# Nhật ký làm việc

## 05/12/2026 – Đợt 0

- Tạo nhánh `chuan-bi/dot-0-workspace`.
- Khôi phục `components/`, `data/`, `translation-data/`, `tree.md` từ git (bản zip Thành gửi không có `components/`, nhưng git có đủ).
- Model ONNX không nằm trong `public/models/` mà nằm trong thư mục build `.open-next/assets/models/` (zip có đủ). Đã chép sang `public/models/`:
  - `comic-text-detector.onnx` (90,3 MB)
  - `manga_panel_detector_fp32_1024.onnx` (9,6 MB)
- Web thật trả 404 cho `/models/*.onnx` vì `.vercelignore` loại `public/models/` → bản production không chạy detector, chỉ dựa vào Google Lens.
- Bỏ `.open-next/` (51 file build, ~131 MB) và `tsconfig.tsbuildinfo` khỏi git; file vẫn còn trên ổ, chạy build sẽ tạo lại.
- `npm install` với `PUPPETEER_SKIP_DOWNLOAD=true` (không tải Chrome riêng; chạy local dùng Chrome/Edge có sẵn trên máy).
- Chạy `npm run dev` ở máy: trang chủ OK; chương 45 mở được (`/api/fetch-manga` 2,6 s, ~11 MB chưa nén ở local); Lens OCR + `/api/translate-text` (~6 s/lần) chạy được. Log server không có lỗi.
- Xác nhận: chương 45 trên MangaDex là bản scan **tiếng Hebrew** → OCR ra chữ "oben" vô nghĩa. Cần lọc ngôn ngữ chương (đợt 1, mục 5).
- Phát hiện: bản chạy ở máy vẫn gửi dữ liệu lên GA4 của web thật (`G-YYVPXWZLF8`) → cần tắt GA khi chạy dev (thêm vào đợt 1).
- Bảng xem thử font: `readora-lab/experiments/xem-thu-font.html` + ảnh `2026-12-05-xem-thu-font.jpg`. Cả 7 font Google (Patrick Hand, Itim, Mali, Sriracha, Baloo 2, Bangers, Nunito) đều có đủ dấu tiếng Việt (`document.fonts.check` = true).

### Quyết định 05/12

- Đồng ý bỏ `.open-next/` và `tsconfig.tsbuildinfo` khỏi git.
- Không nhờ Thành cấp tài nguyên (Vercel, GA, model, bản "ngon hơn"...): nhóm tự làm phần của mình; chi tiết bàn ở đợt sau.

## 05/12/2026 – Đợt 1 (nhánh `toi-uu/dot-1-tai-nhanh`)

Đã sửa:
- `app/api/fetch-manga`: chương MangaDex trả link `/api/image-proxy?url=…` thay vì base64; danh sách trang + chương trước/sau gọi song song; chương trước/sau bỏ qua chương link ngoài. Nhánh Chrome ẩn (Puppeteer) vẫn trả base64 như cũ.
- `app/api/image-proxy`: cho phép host `*.mangadex.network`, gửi `Referer` MangaDex, từ chối phản hồi không phải ảnh; ảnh `data/`, `data-saver/`, `covers/` cache dài (`immutable`).
- `app/api/mangadex`: `Cache-Control: public, s-maxage=300, stale-while-revalidate=1800` thay `no-store`; ảnh bìa 256px (512px cho trang chi tiết + ảnh lớn trang chủ); bỏ chương link ngoài, xếp ưu tiên ngôn ngữ.
- `app/page.tsx` chỉ còn trang chủ; trang đọc chuyển sang `components/ReaderPage.tsx`, nạp động khi có `?reader=1`.
- `components/useMangaTranslator.ts`: `comicTextDetector` và Hachimi nạp lười; ảnh cùng nguồn chỉ tải 1 lần cho cả hiển thị và OCR.
- `components/MangaDexHome.tsx`: khung xương khi tải, ảnh bìa có kích thước + `loading`/`fetchPriority`.
- `app/layout.tsx`: GA chỉ chạy ở bản production.

Số đo ở máy (dev server, cùng mạng):

| Việc | Trước (web thật 04/12) | Sau (local) |
|---|---|---|
| `/api/fetch-manga` chương 19 trang | 8,5 s, ~8 MB | 354 ms, ~4 KB |
| `/api/fetch-manga` chương 21 (44 trang, bản ka) | – | 507 ms, ~8 KB |
| Trang đầu chương hiện trên màn hình | sau khi tải xong cả gói | ~2 s |
| Ảnh bìa thẻ nhỏ | ~125 KB/ảnh (512px) | ~40 KB/ảnh (256px) |

Chưa đo: PageSpeed sau sửa (cần link xem thử Vercel, local dev không đại diện).

Phát hiện:
- 24 chương tiếng Anh của Solo Leveling trên MangaDex là link ngoài (bản chính thức), 0 trang → mở ra lỗi 500. Code cũ còn ưu tiên đúng các chương này. Nay đã bỏ khỏi danh sách; truyện còn 25 chương đọc được (ka 21, he 2, pt-br 1, hi 1).
- Chương nguồn không phải Latin/CJK (Hebrew, Georgian, Thái…) vẫn còn sót ký tự gốc sau khi dịch, ví dụ "ฎๅ..." cạnh "cổng vào!!!" ở chương 21 → việc che/xóa chữ gốc của đợt 2.
- Lint toàn repo còn lỗi cũ (`no-explicit-any`, import thừa); không có lỗi mới từ đợt 1. `tsc --noEmit` pass.
- Đã commit đợt 1 ở máy: `173943e` (chưa push).

## 05/12/2026 – Đợt 1b: đọc cuộn dọc

Lý do: trang đọc cũ chỉ có một canvas cho một ảnh (viết như công cụ sửa bản dịch), phải bấm từng trang; vị trí chữ dịch tính theo kích thước của đúng một ảnh đang hiện.

Đã làm:
- `components/LongStripReader.tsx` (mới): danh sách trang `<img loading="lazy">` qua proxy, mỗi trang tự tính vị trí chữ theo kích thước của nó; nhớ kích thước ảnh đã tải để đổi chế độ không lệch vị trí.
- `components/overlayLayout.ts` (mới): `computeOverlayStyle(overlay, imageSize, displaySize)` tách từ hook, logic giữ nguyên; hook gọi lại hàm này.
- `components/ReaderPage.tsx`: chế độ `strip`/`page` (lưu `readora-reader-layout`), hàng đợi dịch theo trang đang xem, job dịch nền của chế độ từng trang bỏ qua trang đã dịch, nút trang trước/sau ở thanh dưới cuộn tới trang kề bên, phần cuối chương.

Kiểm tra (dev server ở máy, chương 21 Solo Leveling, 44 trang):
- Cuộn tới trang 5: trang 1, 2, 5 đã có chữ dịch, trang 6 đang dịch, các trang xa chưa bị gọi Lens.
- Đổi sang từng trang ở trang 8 và 20: canvas đúng kích thước trang đó (720×2073, 720×2275); đổi lại cuộn dọc giữ đúng trang 8 và 20.
- Mốc thời gian (dev): gọi `/api/fetch-manga` lúc 2,9 s, ảnh trang 1 lúc 3,8 s, Lens lúc 4,0 s, dịch xong trang 1 khoảng 6,7 s.
- Giao diện điện thoại 375 px: ảnh vừa khung, ô "1 / 44 · Sửa trang này" và nhãn "Đang dịch…" hiện đúng.
- `tsc` pass; 2 file mới 0 lỗi lint; `ReaderPage.tsx` không thêm lỗi mới (chỉ đổi vị trí báo một lỗi `set-state-in-effect` có sẵn).

Ghi chú Đợt 1b:
- Dev server chạy lâu (từ 07:29) bị treo, `/api/fetch-manga` không trả lời; đã tắt và chạy lại. Chưa rõ nguyên nhân (có nhiều tiến trình Chrome con của Puppeteer lúc đó).

## 05/12/2026 – Đợt 2A: tăng tốc dịch chữ trong ảnh

Nguyên nhân chậm: trang đọc gửi 3 bóng thoại cùng lúc, nhưng `/api/translate-text` (dịch ảnh) dùng Chrome ẩn mở trang Google Dịch cho từng câu (~2,5 s/câu), qua một hàng đợi chung (`lib/googleTranslateWeb.ts`) nên các câu nối đuôi nhau; thêm tra từ điển minhqnd trước và sau khi dịch.

Đã sửa:
- `app/api/translate-text/route.ts`: nhánh dịch ảnh riêng: bộ nhớ dịch → `google-translate-api-x` → Chrome ẩn (chỉ khi lỗi). Tra từ điển chỉ với từ đơn, chạy song song với lúc dịch; bỏ `verifyVietnameseTerms` (trang đọc không dùng). Nhánh dịch văn bản thường giữ nguyên.
- `lib/translationMemory.ts`: lỗi ghi file chỉ cảnh báo (trên Vercel thư mục dự án chỉ đọc).
- `lib/googleTranslate.ts`: export `normalizeLanguage`.

Số đo (dev server ở máy, 3 trang × 3 câu tiếng Anh, gửi 3 câu cùng lúc như trang đọc):

| | Trước | Sau |
|---|---|---|
| Một trang 3 bóng thoại, câu mới | 7,6–9,2 s | 0,9–1,4 s |
| Một trang, câu đã có trong bộ nhớ dịch | (không dùng bộ nhớ) | ~0,1 s |
| Một câu | 4,0–9,2 s | 0,5–1,4 s |

- Trang đọc thật (chương 21, tiếng Georgia): request dịch câu mới 0,25–1,4 s, một lần 3,3 s; không lần nào phải dùng Chrome ẩn.
- Thử đường dự phòng (mã ngôn ngữ sai để api-x lỗi): tự chuyển sang Chrome ẩn, vẫn trả bản dịch sau 2,4 s.
- Chất lượng: hai cách gần như giống nhau, khác vài chữ ("hầm ngục" / "ngục tối", "nâng cấp" / "lên cấp").
- `tsc` pass, eslint 3 file sửa 0 lỗi.

Phát hiện cho đợt 2:
- Ô trắng che tên truyện ở trang 3 chương 21: Lens đọc logo thành "Tamamy Smint Alammaba", Google phiên âm thành "Tamami Samina El Mba" (không phải giữ nguyên văn), nên lọc "bản dịch = nguyên văn" là chưa đủ. Cần thêm: bỏ ô khi bản dịch chỉ là phiên âm gần giống nguyên văn, chữ Latin lạ trong chương không phải tiếng Latin, hoặc chữ rất to (tiêu đề/logo).
- Cùng trang: "Manraku.ge" → giữ nguyên, "21 MI3A" → "21 cùng nhau" (OCR rác).

Chưa làm: đo trên Vercel (Google có thể chặn tạm IP Vercel khi gọi nhiều; khi đó server tự dùng Chrome ẩn).

## 05/12/2026 – Đợt 2B (phần 1): bỏ ô trên logo, lấy màu nền

Đã làm:
- `components/translationFilters.ts` (mới):
  - `isLatinTextInNonLatinChapter`: chương tiếng Nhật/Hàn/Trung/Georgia/Hebrew… mà vùng chỉ có chữ Latin → không gửi dịch, không phủ ô.
  - `isUntranslated`: bản dịch giống nguyên văn hoặc chỉ là phiên âm (so khung chữ bỏ dấu, giống ≥ 60%, bản dịch tiếng Việt không có dấu) → không phủ ô.
- `components/overlayPaint.ts` (mới): `sampleOverlayColors` lấy trung vị màu của dải viền quanh khung chữ, chọn chữ đen/trắng theo độ sáng; `computeOverlayPaint` cho nền, màu chữ, bo góc 6 px, viền mờ cùng màu nền, bóng chữ.
- `TranslationOverlay` thêm `fillColor`, `textColor`; `useMangaTranslator` gắn bộ lọc + lấy màu khi tạo ô dịch; `LongStripReader` và `PreviewCanvas` bỏ `bg-white` cố định.

Kiểm tra (dev server ở máy):
- Chương 21 (tiếng Georgia) trang 3: bỏ qua "Tamamy Smint Alammaba" (logo tên truyện), "Manraku.ge", "21 MI3A"; logo hiện rõ, không còn ô trắng. Ảnh: `sau-logo-chuong21.jpg` (scratchpad phiên).
- Chương 46 (tiếng Hebrew) trang 2: nền xanh nhạt → ô lấy màu rgb(241, 250, 241) và rgb(238, 250, 239), hòa vào nền. Bóng thoại trắng vẫn ra trắng. Chế độ từng trang dùng cùng màu.
- Độ giống "Tamamy Smint Alammaba" / "Tamami Samina El Mba" = 0,63 (≥ 0,6 → bỏ); "Sung Jinwoo" / "Sung Jin Woo" = 1,0; câu dịch thật 0,0–0,2.
- `tsc` pass; 2 file mới 0 lỗi lint; `useMangaTranslator.ts` vẫn 3 lỗi cũ (`performance.now`), không thêm lỗi.

Còn thấy:
- Ô dịch đúng bằng khung chữ OCR nên có chỗ còn lộ một mẩu nét chữ gốc ở mép (chương 46 trang 2) → mục 4 (xóa nét chữ gốc).
- Chưa gặp trang nền tối thật để xem chữ trắng (logic: độ sáng nền < 140 → chữ trắng).
- Bộ lọc chữ Latin sẽ bỏ cả tiếng động/câu tiếng Anh thật trong truyện tiếng Nhật (hiếm); nếu cần dịch thì dùng chế độ "Từng trang · sửa bản dịch".

## 05/12/2026 – Đợt 2B (phần 2): xóa nét chữ gốc (mục 2.4)

Cách làm (`components/textEraser.ts`, chạy trên trình duyệt, không cần model):
1. Cắt vùng khung chữ + lề (30% cạnh ngắn, 6–32 px), thu nhỏ tối đa 360 px để chạy nhanh.
2. Đo nền trên dải viền quanh khung bằng thống kê chịu nhiễu: trung vị màu; mặt phẳng màu khớp 2 lượt (lượt 2 bỏ điểm lệch xa).
   - **phẳng**: ≥ 75% điểm viền gần trung vị, độ lệch < 10
   - **chuyển màu**: ≥ 75% điểm gần mặt phẳng màu, độ lệch < 16
   - **phức tạp**: còn lại
3. Phẳng / chuyển màu: ngưỡng kép.
   - Điểm lệch mạnh trong khung là hạt giống.
   - Lan sang các điểm lệch nhẹ dính liền (viền sáng quanh chữ, đuôi nét thò ra ngoài khung), giới hạn 25% cạnh ngắn ra ngoài khung.
   - Nới mask theo cỡ chữ, tô bằng màu lan từ nền sát bên (kim tự tháp thu nhỏ + làm mịn).
4. Phức tạp: tô lại cả khung chữ (và đuôi nét khác hẳn màu nền) bằng màu lan từ xung quanh.
5. Khi nền có một màu chiếm đa số, chỉ lan màu từ các điểm gần màu đó (bỏ viền gai đen của bóng thoại).
6. Mép miếng vá mờ dần; lưu PNG (WebP làm lệch màu, lộ khung).

Ô dịch có miếng vá thì nền trong suốt, chữ có bóng ngược màu (`overlayPaint.ts`). `LongStripReader` và `PreviewCanvas` vẽ miếng vá dưới ô dịch (`computePatchStyle`, `getPatchStyle`).

Kiểm tra (chương 46, tiếng Hebrew):
- **Trang 2 (tiêu đề trên nền quầng xanh):** chữ Hebrew bị xóa sạch, không còn ô. Các lần thử trước còn chấm tím (đuôi nét) và bóng trắng hình chữ (viền phát sáng); đã sửa bằng ngưỡng kép + lan đuôi nét.
- **Trang 5:** 8/9 bóng thoại nhận là nền phẳng, xóa sạch. Bóng viền gai nhận là phức tạp. Lần đầu bị vệt xám vì lan màu từ gai đen; đã sửa bằng chỉ lan từ màu nền chính.
- Mỗi miếng vá 1–15 KB.
- `tsc` pass; lint: file mới 0 lỗi; `ReaderPage` 13 lỗi / `PreviewCanvas` 0 / `useMangaTranslator` 3, đều bằng bản trước khi sửa.

Còn thấy:
- Vòng trang trí dính liền chữ (vòng quanh số "46") bị xóa theo.
- Chữ gốc sát viền gai: phần gai ở đáy bóng bị làm mềm.
- Chưa thử trang nền tối thật và nền chấm tram dày.

## 05/12/2026 – Đợt 2B (phần 3): nút xem bản gốc (mục 2.5)

Đã làm (`components/ReaderPage.tsx`):
- Trạng thái `showOriginal`: bật thì truyền danh sách ô dịch rỗng cho `LongStripReader` / `PreviewCanvas`, nên chữ dịch và miếng vá biến mất; bản dịch đã có không bị xóa, việc dịch các trang kế vẫn chạy ngầm.
- Nút "Xem bản gốc" cạnh nút chọn chế độ ở đầu chương (cả hai chế độ); khi bật đổi thành "Đang xem bản gốc · bật bản dịch" (màu vàng).
- Nút "Bản gốc" / "Bản dịch" trong ô nổi "x / y · Sửa trang này" (cuộn dọc) để đổi ngay chỗ đang đọc.
- Không lưu vào máy: mở chương mới luôn hiện bản dịch.

Kiểm tra (chương 46, Chrome ẩn chụp tự động):
- Cuộn dọc: 27 ô dịch + 27 miếng vá → bấm "Bản gốc" còn 0 / 0, chữ Hebrew gốc hiện lại → bấm "Bản dịch" về 27 / 27.
- Từng trang: 5 miếng vá → 0 khi bật bản gốc.
- `tsc` pass; lint `ReaderPage.tsx` 13 lỗi / 9 cảnh báo, bằng trước khi sửa.

## 05/12/2026 – Thử trên Vercel cá nhân (sau Đợt 1, 1b, 2A, 2B)

Lương tạo repo `Okeydokey8525/Dich_Truyen` (remote `ca-nhan` ở máy), đẩy nhánh `toi-uu/dot-1-tai-nhanh` làm `main`, import vào Vercel Hobby (project `dich-truyen`, preset Next.js, thêm `PUPPETEER_SKIP_DOWNLOAD=true`). Build xong ~1 phút. Link: https://dich-truyen-nu.vercel.app

Số đo từ máy Lương (curl / node, đo 2 lần, lần đầu có khởi động nguội):

| | Web thật readora.ddns.net | Bản mới trên Vercel |
|---|---|---|
| Trang chủ (HTML) | 0,5–2,3 s | 0,4–1,6 s |
| `/api/mangadex?action=home` | 2,6–4,3 s | 0,5–2,0 s |
| Mở chương 46 (`/api/fetch-manga`) | 11,3–13,6 s, 25 MB | 0,9–1,8 s, 2 KB (danh sách link ảnh) |
| Một ảnh trang 2 qua `/api/image-proxy` (2,8 MB) | (nằm trong gói 25 MB) | 1,5–2,9 s |
| Dịch 1 trang 3 bóng thoại, câu mới | 7,4–12,5 s (Chrome ẩn) | 1,0–1,9 s (api-x) |

- Trên Vercel, 18 câu mới đều qua `google-translate-api-x`, không lần nào bị Google chặn (429) trong lần thử này.
- Trang đọc trên Vercel: Lens + dịch + xóa chữ chạy đúng (chương 46 trang 1: chữ Hebrew được xóa, chữ dịch hiện trên nền trắng). Nút "Bản gốc" có mặt.
- `/models/comic-text-detector.onnx` vẫn 404 trên Vercel (đúng như dự kiến, `.vercelignore`).
- Bộ nhớ dịch trên Vercel đọc được bản có sẵn trong repo nhưng không ghi thêm được (thư mục chỉ đọc) → Đợt 4.
- Chưa đo PageSpeed.

## 05/12/2026 – Đợt 4A: bộ nhớ dịch dùng chung + dịch cả trang một request

Đã làm:
- `lib/sharedStore.ts` (mới): gọi Upstash Redis REST `/pipeline` bằng `fetch` (MGET; SET EX, tùy chọn NX). Đọc `KV_REST_API_URL` / `KV_REST_API_TOKEN` (tên mặc định của tích hợp Upstash trên Vercel) hoặc `UPSTASH_REDIS_REST_*`. Chờ tối đa 1,5 s; lỗi thì bỏ qua kho 60 s.
- `lib/translationMemory.ts`: tra kho trước rồi tới file `data/translation-memory.json`; có kho thì ghi kho (khóa `tm:v1:<nguồn>:<đích>:<sha1 câu>`, hạn 180 ngày), không ghi file; trên Vercel không có kho thì cũng không cố ghi file.
- `/api/translate-text`: thêm dạng `{ texts: [...], imageTranslation: true }` → `{ results: [...] }` (tối đa 60 câu, mỗi câu ≤ 1.000 ký tự): một lệnh MGET cho cả trang, dịch câu thiếu song song 4 câu, ghi kho một lần. Dạng cũ một câu giữ nguyên.
- `useMangaTranslator`: `translateGGResults` gửi cả trang một request (`prefetchPageTranslations`), câu lỗi mới dịch lại từng câu như cũ.
- Vercel: Lương tạo kho Upstash Free `readora-cache` (vùng iad1, đọc thêm sin1) và gắn vào project `dich-truyen` (Production + Preview).

Kiểm tra ở máy (Redis giả theo kiểu Upstash):
- Không có kho: trang 4 câu mới 1,3 s; mở lại 0,04–0,08 s (từ file).
- Có kho: câu mới ghi vào kho (hạn 15.552.000 s), file không đổi; mở lại 0,07 s từ kho; câu chỉ có trong file vẫn tìm thấy.
- Kho trả lỗi 500: vẫn dịch bình thường (1,5–2,5 s/trang), không treo.
- Trang đọc chương 46: mỗi trang 1 request (1, 5, 16 câu), 22 ô dịch + 22 miếng vá như trước.
- `tsc` pass; lint `useMangaTranslator.ts` 3 lỗi / 7 cảnh báo như cũ, 3 file còn lại 0 lỗi.

Số đo trên Vercel (https://dich-truyen-nu.vercel.app, đo từ máy Lương):

| | Lần 1 (câu mới) | Lần 2–3 (đã có trong kho) |
|---|---|---|
| `/api/translate-text` một trang 3–4 câu | 1,8–2,4 s | 0,3–1,1 s |
| Trang đọc chương 46, request dịch trang 1 câu / 5 câu | 1,9 s / 1,4 s | 0,5 s / 0,3 s |
| Trang đọc: từ lúc mở tới khi trang đầu có chữ dịch | 7,3 s | 3,4 s |

- Lần 2–3 mọi câu trả `translation-memory`; Vercel không ghi được file nên đây là từ kho Redis.
- Phần còn lại của 3,4 s chủ yếu là tải ảnh + Google Lens đọc chữ → đợt 4B (cache cả trang) bỏ được bước Lens.
- Chất lượng: "Hold the line!" → "Giữ đường dây!" (dịch sai nghĩa, do Google; ghi lại để xem ở đợt font/chất lượng).

## 05/12/2026 – Đợt 4B + 4C: cache bản dịch cả trang

Đã làm:
- `lib/pageCacheKey.ts` (mới): mã trang ổn định. MangaDex lấy `data|data-saver/<hash 32 ký tự>/<tên file>` nên mọi máy chủ MangaDex@Home cho cùng một mã; Rawkuma lấy host + đường dẫn. Ảnh người dùng tự tải lên (`blob:`, `data:`) và host lạ không cache.
- `/api/page-cache` (mới): GET trả bản đã lưu; POST lưu `{width, height, overlays}`: vị trí khung, chữ gốc, bản dịch, nền trắng/tối, khung chữ. Không lưu màu nền và miếng vá. Khóa `pc:v1:<đích>:<sha1 mã trang>`, hạn 90 ngày (trang không chữ 7 ngày), `SET NX`: bản đầu tiên được giữ, không ai ghi đè. Kiểm tra chặt: thân ≤ 64 KB, ≤ 80 ô, chữ ≤ 1.000 ký tự, tọa độ nằm trong ảnh. Lượt trúng trả `s-maxage=86400` để CDN Vercel giữ 1 ngày.
- `components/pageCache.ts` + `useMangaTranslator`: khi tự dịch trang MangaDex/Rawkuma thì hỏi cache trước (chờ tối đa 2,5 s). Trúng và đúng kích thước ảnh thì bỏ qua Lens + Google Dịch, chỉ tính lại màu nền + xóa chữ trên máy. Dịch xong trọn vẹn (không vùng lỗi, không bị hủy) thì lưu (gửi kèm `keepalive`). Bản người đọc tự sửa không bao giờ được gửi lên.
- `lib/sharedStore.ts`: `setMany` chỉ báo "đã lưu" khi mọi lệnh SET trả OK (trước đây NX bị bỏ qua vẫn báo đã lưu).

Kiểm tra ở máy (Redis giả):
- Lần 1: 4 lần hỏi đều trượt, 3 trang lưu (485 B / 1,3 KB / 5,1 KB). Lần 2: 3 lần trúng, 0 Lens, 0 dịch, không ghi lại; chữ gốc vẫn được xóa, chữ dịch đúng chỗ.
- API: ảnh `blob:`, host lạ, ngôn ngữ đích sai, ô thiếu bản dịch → 400; thân 70 KB → 413; ghi lần 2 cùng trang → `saved:false`, bản cũ giữ nguyên; link qua máy chủ @Home khác cùng hash → trúng.
- `tsc` pass; lint `useMangaTranslator.ts` 3 lỗi / 7 cảnh báo như cũ.

Số đo trên Vercel (https://dich-truyen-nu.vercel.app, chương 46, đo từ máy Lương):

| | Lần mở 1 (chưa có cache) | Lần mở sau (trang đã có cache) |
|---|---|---|
| Từ lúc mở tới khi trang đầu có chữ dịch | 7,4 s | 2,6–3,4 s |
| Gọi Google Lens | có (mỗi trang) | 0 (lần 5: cả 4 trang trúng) |
| Gọi `/api/translate-text` | có | 0 |
| `/api/page-cache` GET | 0,3–1,7 s (trượt) | 0,07–1,5 s (trúng) |
| `/api/page-cache` POST | 0,3–0,5 s, chạy nền | không gửi |

- Số lần sau (2,6–3,4 s) gần bằng số 4A (3,4 s) vì phần lớn thời gian là tải ảnh trang qua `/api/image-proxy` (1,5–2,9 s/ảnh 2,8 MB). Cái lợi của 4B là không còn gọi Lens và Google: đỡ rủi ro bị Google chặn, và trang nhiều chữ hiện bản dịch ngay khi ảnh tải xong.
- Ghi chú đo: script đóng trình duyệt sớm thì trang đang dịch dở chưa kịp lưu. Đây là hành vi đúng (chỉ lưu khi dịch trọn vẹn); chờ thêm 20 s thì trang 3–4 được lưu, lần sau trúng hết.
- Chưa kiểm tra CDN Vercel có giữ lượt trúng hay không (header `x-vercel-cache`).
- Bước tiếp theo nếu cần nhanh hơn: tăng tốc tải ảnh (ảnh `data-saver` cho điện thoại, hoặc tải ảnh thẳng từ MangaDex khi được).


## 05/12/2026 – Đợt 5A: Việt hóa giao diện + sửa lỗi hiển thị

Đã làm:
- Đầu trang: bỏ dòng email (chân trang vẫn có), "About us" → "Giới thiệu". Điện thoại: logo + menu một hàng, ô tìm kiếm rộng hết hàng dưới (trước là 3 hàng và ô tìm bị ép còn "Solo Leve…").
- Trang chủ: "Truyện mới nổi bật", "Chương mới cập nhật", "Đề xuất", "Truyện vừa cập nhật", "Truyện mới thêm"; thể loại tiếng Việt. Mục chương mới trước đây gắn cờ Anh cho mọi chương (kể cả chương tiếng Hàn, Nga) → nay hiện đúng ngôn ngữ của chương (API trả thêm `language`).
- Trang truyện: mô tả hiện link bấm được, đường kẻ, chấm đầu dòng; mô tả dài thu gọn + "Xem thêm". "Hoàn thành · năm 2018 · 25 chương"; mã ngôn ngữ "he", "ka" → "Tiếng Do Thái", "Tiếng Georgia" (dùng `Intl.DisplayNames` tiếng Việt, vài mã MangaDex đặc biệt tự đặt tên).
- Trang đọc: "Chương 46", "‹ Chương trước / Chương sau ›"; nút nổi "x / y · Bản gốc · Sửa trang này" chỉ hiện khi đã cuộn quá 320 px (trước đây đè lên ô tìm kiếm ở đầu trang).
- Chân trang "Hỗ trợ • Liên hệ • Góp ý", "Quyền riêng tư"; `<html lang="vi">`; trang giới thiệu "Giới thiệu Readora" (trước ghi nhầm "Redora").

Kiểm tra:
- `tsc` pass; lint từng file sửa giữ nguyên số lỗi/cảnh báo cũ, 2 file mới 0 lỗi.
- Chụp trang chủ, trang truyện, trang đọc ở 1366 px và 390 px; màn 360 px logo + menu vẫn một hàng; không file nào tràn ngang.
- Nút nổi: ở đầu trang không hiện, cuộn xuống 1.500 px thì hiện.
- Mô tả Solo Leveling: 4 link bấm được (Pocket Comics, WebNovel, Tapas, Kakao Webtoon), không còn `**` hay `](`. Link có ngoặc trong URL (WebNovel) được giữ đủ.

Chưa đổi: tiêu đề tab và mô tả SEO ("Readora | Translate Manga, Manhwa, and Manhua Images") vì ảnh hưởng tìm kiếm Google, cần Thành quyết; mô tả truyện vẫn tiếng Anh như MangaDex trả về.

## 05/12/2026 – Đợt 5B: lịch sử đọc, theo dõi, tủ truyện (lưu trên máy)

Đã làm:
- `lib/library.ts`: lưu trong localStorage khóa `readora-library-v1` (không cần tài khoản, không ghi lên server). Gồm lịch sử đọc (tối đa 60 truyện, mỗi truyện nhớ chương + trang đang đọc), danh sách theo dõi, và chương đã đọc (khóa `id:<chapterId>` và `n:<số chương>`). Đọc bằng `useSyncExternalStore`, các tab khác tự cập nhật qua sự kiện `storage`.
- Trình đọc: tự ghi chương + trang đang xem (chờ 800 ms sau lần cuộn cuối). Link có `&page=N` thì mở lại đúng trang (chỉ ở chế độ cuộn dọc).
- Trang truyện: nút "Đọc tiếp chương X · trang P" khi đã đọc dở; nút "Theo dõi"/"Đang theo dõi"; chương đang đọc có nhãn "Đang đọc · trang p/n", chương đã đọc mờ đi + "Đã đọc"; ô "Tìm chương" khi có hơn 10 chương (gõ "12" hoặc "chương 12").
- Trang chủ: mục "Đọc tiếp" (4 truyện gần nhất, có thanh tiến độ); không đọc gì thì không hiện.
- Trang mới `/tu-truyen`: "Đang đọc" (xóa từng truyện hoặc xóa hết lịch sử) và "Đang theo dõi" (đã đọc tới chương mấy, bỏ theo dõi).
- Menu: thêm "Tủ truyện". Điện thoại hẹp: dưới 380 px ẩn "Giới thiệu", dưới 440 px ẩn "Nguồn" (vẫn có ở chân trang) để logo + menu giữ một hàng.

Kiểm tra (Puppeteer, 390 px, local):
- Đọc Solo Leveling chương 46 tới trang 3 → lịch sử lưu `chapter 46, page 3/11`, có ảnh bìa.
- Trang truyện hiện "Đọc tiếp chương 46 · trang 3", dòng "Chương 46 Đang đọc · trang 3/11"; bấm Theo dõi → "Đang theo dõi"; tìm "12" chỉ còn Chương 12.
- Trang chủ có mục "Đọc tiếp"; Tủ truyện có "Đang đọc (1)", "Đang theo dõi (1)".
- Bấm thẻ đọc tiếp → link kết thúc `&page=3`, trình đọc mở ở "3 / 11".
- Đầu trang đo ở 360/375/390/412/430/639 px: logo và menu cùng hàng, không tràn ngang.
- `tsc` pass; lint: file mới 0 lỗi (chỉ cảnh báo `<img>` như các file cũ), file sửa không thêm lỗi.

Giới hạn: dữ liệu chỉ nằm trên trình duyệt đang dùng (đổi máy là mất); chế độ đọc từng trang (canvas) chưa nhảy tới trang đã lưu, mở ở trang 1.

## 05/12/2026 – Đợt 5C-1: giao diện mẫu C (trang chủ, đầu trang, danh mục, tủ truyện)

Bối cảnh: làm 3 mẫu trên bảng vẽ riêng (A tối gọn, B giấy sáng, C theo bố cục TruyenQQ). Lương duyệt mẫu C. Chỉ học bố cục (thanh danh mục, nhãn trên ảnh bìa, lưới 2 cột trên điện thoại, nút "Xem thêm"); không lấy màu cam, logo, phông của họ.

Đã làm:
- Đầu trang (`ReadoraHeaderWithSources`): nền trắng, ô tìm kiếm bo tròn có nút tím, nút "Tủ truyện" / "Ủng hộ"; thanh danh mục tím rộng hết màn hình (Trang chủ, Chương mới, Đề xuất, Truyện mới thêm, Manga, Manhwa, Manhua, Nguồn truyện, Giới thiệu), điện thoại vuốt ngang. Logo cũ màu trắng nên đảo màu (`invert`). Máy tính dính đầu trang khi cuộn; điện thoại không dính (đầu trang cao 159 px).
- Đầu trang giờ đặt NGOÀI khung `max-w` của từng trang (about, manga, search, sources, support, tu-truyen, danh mục, trình đọc).
- Trang chủ nền sáng: 4 nút tắt trên điện thoại (Manga · Nhật, Manhwa · Hàn, Manhua · Trung, Tủ truyện), Đọc tiếp, hàng ngang "Truyện mới nổi bật", lưới "Chương mới cập nhật" (nhãn giờ đăng, nhãn ngôn ngữ tiếng Việt, nút theo dõi trên ảnh, bấm "Chương N" mở thẳng trình đọc), lưới "Đề xuất cho bạn", nút "Xem thêm". Bỏ 2 mục "Truyện vừa cập nhật", "Truyện mới thêm" khỏi trang chủ (vẫn có trên thanh danh mục).
- Thẻ truyện dùng chung `MangaTile` (trang chủ + trang danh mục). `timeAgo` chuyển vào `lib/viLabels.ts`.
- API `/api/mangadex?action=category`: thêm `manga` / `manhwa` / `manhua` (lọc `originalLanguage[]` ja / ko / zh + zh-hk, xếp theo chương mới nhất).
- Tủ truyện và thẻ Đọc tiếp chuyển nền sáng.

Kiểm tra (local, Puppeteer, 1366 px và 390 px):
- API danh mục manga / manhwa / manhua: mỗi loại 24 truyện, đúng nước gốc (ví dụ Manhwa: "Villain Classroom", Manhua: "Legend of Star General").
- Trang chủ, Manhwa, Tủ truyện, trang truyện: không tràn ngang ở cả 2 cỡ; đầu trang rộng đủ 1366 / 390 px.
- Bấm nút theo dõi trên ảnh bìa → lưu vào Tủ truyện; link "Chương N" dạng `/?reader=1&manga=…&chapter=…&url=…`.
- Điện thoại cuộn hết trang: 36/36 ảnh bìa tải xong.
- `tsc` pass; lint không thêm lỗi ở file nào (trang chủ còn 1 cảnh báo `<img>`, trước là 6).

Còn lại (5C-2): trang truyện, tìm kiếm, giới thiệu, nguồn, ủng hộ và chân trang vẫn nền tối dưới đầu trang trắng.

## 06/12/2026 – Đợt 5C-2: chuyển nốt các trang sang nền sáng

Đã làm:
- Trang truyện, tìm kiếm, giới thiệu, nguồn truyện, ủng hộ, quyền riêng tư và phần mô tả truyện (`MangaDescription`) đổi sang bộ màu mẫu C: nền `#eef0f4`, thẻ trắng, chữ `#1f2330`, điểm nhấn tím `#4b43c9`. Đổi bằng một bảng ánh xạ lớp màu (165 lớp), không còn sót lớp màu tối nào.
- Chân trang (`app/layout.tsx`) thành dải trắng có viền trên, chữ xám `#5b6170`.
- Trình đọc giữ nền tối như cũ (đọc truyện đỡ chói).

Kiểm tra (local, Puppeteer, 1366 px và 390 px): 6 trang đều có nền `rgb(238,240,244)`, chân trang trắng, không tràn ngang. `tsc` pass; lint 8 file không thêm lỗi.

## 06/12/2026 – Đợt 5D: tùy chọn đọc

Đã làm:
- Nút "Tùy chọn đọc" ở thanh công cụ đầu chương và nút bánh răng trong thanh nổi; mở bảng (điện thoại: trượt từ dưới lên; máy tính: hộp giữa màn hình).
- 5 tùy chọn: bề rộng trang (Hẹp 600 / Vừa 800 / Rộng 1000 px / Tràn màn hình), khoảng cách giữa trang (0 / 8 / 24 px), màu nền (đen / xám / trắng), cỡ chữ bản dịch (85 / 100 / 115 / 130 %), kiểu chữ (truyện tranh / không chân / có chân — chỉ dùng phông có sẵn trên máy). Có nút "Đặt lại mặc định".
- Lưu ở localStorage `readora-reader-prefs-v1` (`lib/readerPrefs.ts`). Chỉ áp cho chế độ cuộn dọc; chế độ từng trang (sửa bản dịch) giữ mặc định.
- `computeOverlayStyle` nhận thêm phông và hệ số cỡ chữ; vẫn tự thu nhỏ chữ cho vừa khung thoại, nên chữ "Rất lớn" chỉ lớn khi khung còn chỗ.

Kiểm tra (local, Puppeteer, 1366 px và 390 px): mặc định nền đen, rộng 800 px, khoảng cách 0; chọn Hẹp + Lớn + Trắng + Rất lớn + Có chân thì nền `rgb(244,245,248)`, rộng 600 px, khoảng cách 24 px, phông Times New Roman, cỡ chữ 22 → 28,6 px (máy tính); tải lại trang vẫn giữ. Không tràn ngang. `tsc` pass; lint không thêm lỗi (ReaderPage vẫn 13E/9W như trước, 4 file còn lại 0).

## 06/12/2026 – Đợt 5E: cuộn dọc tự dịch nối tiếp

- Trước: chỉ dịch trang đang đọc + 2 trang kế, dịch xong thì dừng tới khi người đọc cuộn xuống.
- Sau: vẫn ưu tiên 3 trang quanh chỗ đang đọc; khi 3 trang đó xong thì tự dịch tiếp các trang sau (lần lượt từng trang) tới hết chương. Cuộn tới đâu thì ưu tiên lại 3 trang ở đó.
- Đánh đổi: mở chương mà chỉ đọc vài trang vẫn tốn lượt Lens/Google cho cả chương; cache cả trang (đợt 4B) giúp người sau không tốn lại.
- Kiểm tra (local, chương 46, 11 trang, không cuộn): cả 11 trang được xử lý trong ~38 s (11 lần hỏi cache trang, 11 lần dịch). `tsc` pass; lint ReaderPage không đổi.

## 07/12/2026 – Đợt 3, mốc M0: bộ đánh giá

Tất cả nằm ngoài repo, trong `C:\LeDucLuong\readora-lab\` (ảnh có bản quyền, chỉ đo nội bộ):
- 63 trang từ MangaDex (bản dịch tiếng Anh): 21 manga Nhật (trắng đen), 21 manhwa Hàn (màu, ảnh dọc cao 2.100–10.000 px), 21 manhua Trung (màu). 56 MB. `scripts/m0-collect.mjs`.
- Bản nháp tự động cho mỗi trang (`scripts/m0-drafts.mjs`): dòng chữ Google Lens (gửi nguyên trang như web) + khung `comic-text-detector` (chạy bằng onnxruntime-node, giống code web).
- Trang gán nhãn `tools/label.html` (server `scripts/serve-label.mjs`, cổng 5178): vẽ ô thoại (đa giác), chữ ngoài ô (chữ nhật), hiện gợi ý Lens/detector, lưu từng trang.
- Script đo `scripts/m0-eval.mjs`: tìm thấy / chính xác / IoU mặt nạ / ms mỗi trang, chia theo nhóm. Tự kiểm tra bằng nhãn giả: 100 % và IoU 1,000.

Số đo bản nháp (chưa có nhãn thật):

| Nhóm | Dòng Lens/trang | Trang Lens rỗng | Khung detector/trang | Dòng Lens nằm trong khung detector | Lens | Detector (CPU) |
|---|---|---|---|---|---|---|
| manga | 26,8 | 0 | 5,4 | 76,4 % | 1,06 s | 1,09 s |
| manhwa | 17,7 | 2 | 4,8 | 91,1 % | 1,54 s | 1,09 s |
| manhua | 11,5 | 6 | 3,4 | 92,5 % | 1,54 s | 1,12 s |

- 8 trang Lens rỗng đều là trang không có chữ (detector cũng 0–1 khung); giữ lại để đo báo nhầm.
- Manga: detector cũ bỏ sót ~24 % dòng chữ Lens thấy (một phần là tên truyện, chữ trang trí; nhãn thật sẽ tách rõ).
- Việc tiếp: Lương gán nhãn 63 trang → chạy `m0-eval.mjs` lấy số đo nền cho detector cũ và Lens gom dòng.

## 11/12/2026 – Đợt 5F: ảnh lỗi, mở lại đúng trang, đo hiệu năng

- Ảnh trang lỗi (cuộn dọc): trình đọc xin lại danh sách trang của chương và thay link, giữ id nên bản dịch còn nguyên; tự động tối đa 3 lần mỗi chương, cách nhau ≥ 20 s. Trang lỗi hiện ô "Không tải được trang N / Thử lại" (bấm là xin lại + tải lại ảnh).
- Ghi chú: hiện `/at-home/server` trả `baseUrl` không kèm token (máy chủ `*.mangadex.network`), nên "link hết hạn sau 15 phút" có thể không còn xảy ra; phần này chủ yếu đỡ khi máy chủ ảnh hỏng giữa chừng. Chưa tái hiện được lỗi thật, đã thử bằng cách làm hỏng link ảnh trang 2: trang gọi lại `/api/fetch-manga` 1 lần, hiện ô lỗi, bấm "Thử lại" thì ảnh tải lại được.
- Chế độ từng trang: `&page=N` mở thẳng trang N (so ảnh thu nhỏ: canvas giống trang 5 nhất, lệch 39 so với ≥ 65 của trang khác). Sửa luôn lỗi cũ: chọn "Từng trang" rồi tải lại thì React báo lệch hydration (máy chủ vẽ cuộn dọc) → đọc chế độ qua `useSyncExternalStore`.
- `/api/fetch-manga`: chương MangaDex link ngoài (API trả `hash` rỗng) trả 404 "Chương này không có ảnh trên MangaDex…" trong 0,4 s; trước đó chạy Chrome ẩn ~2,5 s rồi báo "Unexpected token '<'". MangaDex trả HTML thì báo 503 dễ hiểu.
- `tsc` pass; lint không thêm lỗi (ReaderPage 13E/9W, route 0E/3W, LongStripReader 0).
- Kiểm tra trên Vercel cá nhân (Puppeteer): từng trang + `&page=5` mở trang 5 (lệch 2, trang khác 57–83), không lỗi hydration; ảnh trang 2 hỏng → 1 lần gọi lại `/api/fetch-manga` + ô "Thử lại", bấm thì ảnh tải lại được; chương link ngoài trả 404 kèm lời báo.

Đo hiệu năng (11/12): API PageSpeed miễn phí không khóa báo hết lượt trong ngày, nên đo bằng Chrome trên máy + Puppeteer, giả lập điện thoại như PageSpeed (Slow 4G: RTT 150 ms, 1,6 Mbps; CPU chậm 4 lần; 412×823). Đây **không phải điểm PageSpeed**, chỉ là các chỉ số cùng loại; trung vị 3 lần. Ngưỡng "tốt" của Google: LCP ≤ 2,5 s, TBT ≤ 200 ms.

| Trang | Bản mới: LCP · TBT · tải | Web gốc: LCP · TBT · tải |
|---|---|---|
| Trang chủ, điện thoại | 4,0 s · 1194 ms · 497 KB | 8,8 s · 2001 ms · 987 KB |
| Trang truyện, điện thoại | 3,7 s · 985 ms · 578 KB | 3,5 s · 854 ms · 933 KB |
| Trang chủ, máy tính | 2,1 s · 20 ms · 3151 KB | 2,8 s · 178 ms · 5060 KB |
| Trang truyện, máy tính | 1,1 s · 15 ms · 603 KB | 1,3 s · 163 ms · 933 KB |

- CLS = 0 ở mọi lần đo; FCP ~1,0–1,2 s ở cả hai bản.
- Trang truyện trên điện thoại: bản mới tải ít hơn (578 so với 933 KB) nhưng chưa nhanh hơn: LCP chồng nhau (3 lần: 3,5–4,1 s so với 3,4–3,6 s), TBT bản mới cao hơn ở cả 3 lần (914–1173 ms so với 784–872 ms), có thể do JavaScript thêm ở đợt 5B/5C (tủ truyện, danh sách chương); chưa xác minh nguyên nhân.
- Trang chủ bản mới: LCP giảm khoảng một nửa và tải ít hơn khoảng một nửa so với web gốc. Còn xa mục tiêu "PageSpeed ≥ 85": TBT (JavaScript chạy chặn) vẫn ~1 s trên điện thoại, LCP ~3,7–4 s. Muốn đo điểm thật cần khóa API PageSpeed (miễn phí, cần tài khoản Google) hoặc chạy Lighthouse.

## 11/12/2026 – Đợt 5G: phông Patrick Hand, cỡ chữ tối thiểu

Lương chọn (11/12): phông Patrick Hand; cỡ chữ tối thiểu theo bề rộng trang.
- Phông: `lib/readerFonts.ts` dùng `next/font/google` (latin + vietnamese, độ đậm 400, `preload: false` nên trang chủ không tải). Thay Comic Sans ở lựa chọn "Truyện tranh" (Android không có Comic Sans nên trước đây hiện phông khác). Trình đọc gọi `document.fonts.load` rồi đo lại chữ; bỏ `font-semibold` ở ô chữ để không tô đậm giả.
- Cỡ chữ: sàn = 1,6 % bề rộng trang đang hiển thị, kẹp 10–13 px, nhân hệ số cỡ chữ (trước đây sàn 4 px). Ở cỡ sàn mà chưa vừa: nới khung quanh tâm ô, rộng thêm tối đa 30 %, rồi cao thêm đúng phần chữ cần (không cắt chữ); khung được giữ trong ảnh.
- Đo (local, chương 10 "Yoimiya Nagi", 6 trang đầu, Puppeteer):

| | Điện thoại 390 px (trang rộng 358 px) | Máy tính 1366 px (trang rộng 800 px) |
|---|---|---|
| Trước: số ô · nhỏ nhất · trung vị · ô < 8 px · ô bị cắt chữ | 36 · 4 px · 5 px · 35 · 7 | 12 · 4 px · 12,5 px · 1 · 0 |
| Sau | 36 · 10 px · 10 px · 0 · 0 | 12 · 12 px · 13,1 px · 0 · 0 |

- Đánh đổi: trên điện thoại một số ô nới ra lấn mép bóng thoại (thấy trong ảnh `5g-sau-dt-trang2.jpg`), đổi lại đọc được và không mất chữ.
- `tsc` pass; lint không thêm lỗi (overlayLayout, readerPrefs, readerFonts, LongStripReader 0; PreviewCanvas 0E/3W như trước).
- Trên Vercel cá nhân: số đo giống hệt local (điện thoại 36 ô đều 10 px, 0 ô cắt chữ; máy tính 12–13,1 px), phông là Patrick Hand. Phông tải ở trang đọc: 3 file woff2, tổng 30 KB; trang chủ: 0 file phông.

## 11/12/2026 – Đợt 5H-1: chữ dịch nằm trong bong bóng thoại

Lương góp ý (11/12): chữ dịch vẫn lấn ra ngoài bong bóng; nên xuống hàng theo bong bóng thay vì để chữ nhỏ.
Nguyên nhân: ô dịch chỉ bám theo khung chữ OCR (hẹp hơn bong bóng); web không biết viền bong bóng nên 5G phải nới khung kiểu mò.

Cách làm (`components/bubbleFit.ts`, chạy trên trình duyệt):
- Cắt ảnh quanh khung chữ (nới 0,7 lần chiều ngang, 1,2 lần chiều cao), lấy màu nền là trung vị dải ngay ngoài khung chữ.
- Tô loang từ khung chữ ra các điểm cùng màu nền; dừng ở viền bong bóng, mép vùng cắt và khung chữ của ô khác trên trang; lấp lỗ do nét chữ sót.
- Trong các hình chữ nhật nằm trong vùng và chứa tâm khung chữ, chọn hình cho cỡ chữ ước tính lớn nhất với chính câu dịch (giới hạn theo diện tích, từ dài nhất, chiều cao dòng); bằng điểm thì chọn hình rộng hơn.
- `overlayLayout` (chỉ chế độ cuộn dọc): cỡ chữ từ 1,3 lần sàn (≤ 22 px) giảm dần tới 9 px trên điện thoại (0,9 lần sàn), vẫn không vừa thì cao thêm thay vì cắt chữ. Sửa luôn lệch khoảng cách dòng (đo 1,12, hiển thị 1,15) và trừ hao 4 % cho giãn chữ.

Các lần thử (ghi lại vì có ích cho M1):
1. Đòi bong bóng khép kín: chỉ 15/64 ô tìm được (49 ô "rò": bong bóng cao hơn vùng cắt, bong bóng hở nối khe khung tranh, chữ trên nền trắng).
2. Bỏ điều kiện khép kín, lấy hình diện tích lớn nhất chứa tâm: 100 % tìm được nhưng ra dải cao-hẹp, chữ nhỏ hơn.
3. Chấm điểm theo cỡ chữ ước tính có trần = cỡ dòng chữ gốc: trên điện thoại trần (~8 px) thấp hơn sàn nên chọn hình quá thấp. Bỏ trần, bằng điểm chọn hình rộng.
4. Hai đoạn chữ trên nền trắng nằm sát nhau bị đè: chặn vùng của ô này lấn vào khung chữ ô khác.

Số đo (local, Puppeteer; cỡ chữ của các ô trên các trang đầu):

| Chương | Màn hình | 5G: trung vị · ô bị cắt | 5H-1: trung vị · ô bị cắt · ô xếp trong vùng tìm được |
|---|---|---|---|
| Manga trắng đen (Yoimiya Nagi ch.10, 6 trang) | Điện thoại 358 px | 10 px · 0 (nhưng nhiều ô lấn ra ngoài bong bóng) | 9 px · 0 · 36/36 |
| như trên | Máy tính 800 px | 13,1 px · 0 | 16,6 px · 0 · 12/12 |
| Manhwa màu (Omniscient Reader ch.255, 4 trang) | Điện thoại / máy tính | chưa đo | 13 px / 16,6 px · 0 · 24/25 và 13/14 |
| Manhua màu (Nán Hào Shàng Fēng ch.1, 4 trang) | Điện thoại / máy tính | chưa đo | 13 px / 22 px · 0 · 12/12 và 8/8 |

- Tỉ lệ tìm được vùng trên cả chương trắng đen: 128/129 ô. Thời gian: trung bình ~4 ms/ô, lâu nhất ~20 ms (máy Ryzen 7 250, chưa giả lập điện thoại chậm).
- Hạn chế còn lại: trên điện thoại, bong bóng của manga trắng đen chỉ rộng 40–70 px nên câu tiếng Việt dài vẫn xuống 9–9,5 px; hình chữ nhật bên trong bong bóng bầu dục bỏ phí khoảng 1/3 diện tích. Hướng 5H-2: xếp từng dòng theo bề rộng thật của bong bóng ở dòng đó.
- Chưa kiểm: bong bóng nền tối chữ trắng, truyện có nền tranh rối sát chữ.
- Trên Vercel cá nhân (bản ed0ffb6, chương trắng đen): điện thoại 49/49 ô xếp trong vùng tìm được, trung vị 9 px, 0 ô cắt chữ; máy tính 19/19 ô, trung vị 16,6 px, 0 ô cắt chữ (số ô nhiều hơn local vì trang lấy từ cache dịch sẵn).

## 11/12/2026 – Đợt 5H-2: xếp từng dòng theo hình bong bóng

- `bubbleFit` trả thêm hình dạng: ở mỗi hàng (theo lưới làm việc ≤ 240 điểm), đoạn liền cùng màu nền chứa cột tâm khung chữ, đi lên/xuống tới khi gặp viền.
- `overlayLayout.layoutInShape`: thử cỡ từ trần xuống sàn (bước 0,5 px), với mỗi cỡ thử 1, 2, 3… dòng đặt giữa bong bóng; dòng thứ i rộng tối đa bằng bong bóng ở độ cao của dòng đó (đối xứng quanh cột tâm, chừa 0,3 cỡ chữ mỗi bên), không cắt đôi từ. Bề rộng từ đo một lần ở 100 px rồi nhân tỉ lệ nên nhanh. Dùng khi cho chữ to bằng hoặc hơn cách hình chữ nhật (5H-1), hoặc khi cách đó phải nới khung.
- Chế độ từng trang cũng xếp trong bong bóng (trình sửa chỉ đổi chữ, không dời ô nên dữ liệu bong bóng vẫn đúng).

Số đo (local, cùng cách đo 5H-1; trung vị · ô 8–10 px · ô cắt chữ · ô xếp theo hình):

| Chương | Màn hình | 5H-1 | 5H-2 |
|---|---|---|---|
| Manga trắng đen (6 trang, 36 ô) | Điện thoại | 9 px · 24 · 0 · – | **10 px · 17** · 0 · 23/36 |
| như trên (12 ô) | Máy tính | 16,6 px · 0 · 0 | 16,6 px · 0 · 0 · 11/12 |
| Manhwa màu (25 ô) | Điện thoại | 13 px · 4 · 0 | 13 px · 3 · 0 · 19/25 |
| Manhua màu (12 ô) | Điện thoại | 13 px · 1 · 0 | 13 px · 1 · 0 · 9/12 |

- Chế độ từng trang (máy tính, trang 2): 5/5 ô xếp theo hình, cỡ 17,6–22 px, không lỗi trên trang.
- Ô không xếp theo hình được (13/36 trên điện thoại) là bong bóng quá nhỏ hoặc có từ dài hơn bề rộng dòng; các ô này giữ cách 5H-1.
- Trên Vercel cá nhân (bản 588b6a2): giống hệt local (điện thoại 36 ô, trung vị 10 px, 23 ô xếp theo hình, 0 ô cắt chữ; máy tính trung vị 16,6 px, 11/12 ô xếp theo hình).

## 11/12/2026 – Đợt 5I-1: chỉ dịch lời thoại

Lương yêu cầu: không dịch chữ hiệu ứng ("đùng đùng"…) và những chữ không liên quan, chỉ dịch câu thoại.

Cách làm (`components/sfxFilter.ts`, chạy trên máy người đọc trước khi gửi đi dịch, và chạy lại trên bản lấy từ cache trang):
1. Quảng cáo / credit: tên web (".com", "discord.gg"…), trang credit (dòng chỉ có TRANSLATOR, RAWS, Staff…), "Art by / Story by / Adapted by", tiêu đề chương ("CHAPTER 255", "EPISODE 42."), watermark nền tảng (有妖气原创漫画, 네이버 웹툰…).
2. Chữ khác hệ chữ của trang: chữ Nhật/Hàn/Trung trong chương tiếng Anh/Việt, chữ Nhật/Trung trong chương tiếng Hàn, chữ Hàn trong chương tiếng Trung/Nhật → chữ vẽ còn sót.
3. Từ tượng thanh: từ điển Nhật/Hàn/Trung/Anh (ドン, 쾅, 轰, BOOM, CRACKLE…) và mẫu lặp (ドキドキ, 두근두근); chỉ bỏ khi chữ không nằm trên nền phẳng (đo độ đồng màu dải viền quanh chữ < 85 %) hoặc chữ to hơn hẳn chữ thoại trên trang.
4. Chữ ngắn (1 từ Latin ≤ 8 chữ cái, ≤ 4 chữ Nhật/Hàn/Trung), rất to, nằm trên hình.
- An toàn: chữ trên nền phẳng với cỡ bình thường (bong bóng, ô lời dẫn) không bị bỏ, trừ quảng cáo. Thử 31 từ tượng thanh mẫu + 20 câu phân loại (gồm câu thoại dễ nhầm: "I'm cleaning the room", "The staff here are nice", "That was part of the plan"): đúng hết.

Đo trên local (đếm các vùng bị bỏ, đọc lại từng vùng):

| Chương | Trang | Vùng bị bỏ | Đúng là không phải thoại | Câu thoại bị bỏ nhầm |
|---|---|---|---|---|
| Manga trắng đen (EN) | 6 | 5: SLIDE, CRACKLE ×2, STUNNED, giá tiền vẽ | 5 | 0 |
| Manhwa màu (EN, Flame) | 3 | 22: quảng cáo, Discord, trang credit, tiêu đề, "NEV" chữ bìa | 22 | 0 |
| Manhua màu (EN) | 4 | 2: Whoosh ×2 | 2 | 0 |
| Manhua raw tiếng Trung | 6 | 7: watermark 有妖气原创漫画, link weibo | 7 | 0 |
| Manga tiếng Hàn (dịch từ Nhật) | 6 | 0 | – | 0 |

Còn sót: chữ bìa trên nền trắng (lưới chữ "OMNISCIENT READER" → 1 ô "CÁI ĐÓ"), bìa chương tiếng Hàn toàn chữ Nhật (cả trang là chữ Nhật nên không biết là chữ lạ); "呼呼一", "哒哒哒" trên nền phẳng được giữ theo nguyên tắc an toàn.
- Trên Vercel cá nhân (bản 01ba381), manhwa 3 trang đầu lấy từ cache trang cũ: vẫn bỏ đủ quảng cáo, trang credit, tiêu đề (cache cũ được lọc lại trên máy).

## 11/12/2026 – Xem TruyenQQ, NetTruyen; Đợt 6A: sáng/tối

Xem trang chủ, trang truyện, trang đọc của truyenqqko.com và hinettruyen.com (Lương mở sẵn). Điểm chung: nút bóng đèn sáng/tối, menu Thể loại ▾ (~46 thể loại) và Xếp hạng ▾ (Top ngày/tuần/tháng), Lịch sử, Theo dõi; trang chủ có dải truyện đề cử, lưới truyện mới (NetTruyen: mỗi ô 3 chương mới + thời gian) và cột Top tháng/tuần/ngày; trang truyện có lượt xem/theo dõi, Đọc từ đầu/mới nhất, danh sách chương kèm ngày; trang đọc có phím ← → chuyển chương, chọn chương, thanh dưới đáy, đổi server ảnh, báo lỗi chương, bình luận. Không học: quảng cáo che màn hình, footer đầy link cá cược. Kế hoạch 6A–6E, 7A–7C ghi trong `KE_HOACH.md`.

Đợt 6A:
- `app/globals.css`: biến màu theo vai trò cho `:root` (sáng, giữ đúng màu cũ) và `[data-theme=dark]`; `@custom-variant dark` theo `data-theme`. Bỏ đổi màu nền theo `prefers-color-scheme` cũ (trước đây máy để tối thì nền body tối nhưng thẻ vẫn trắng).
- `lib/themeScript.ts` (script chạy trong `<head>`, theo hướng dẫn "preventing flash before hydration" của Next 16), `lib/theme.ts` (`useThemePreference`, `setThemePreference`, nghe đổi sáng/tối của máy khi đang "Theo máy"), `components/ThemeToggle.tsx`.
- Đổi 286 lớp màu cứng sang màu theo vai trò ở 13 file. Giữ nguyên các nhãn màu riêng trên ảnh bìa và nút Manga/Manhwa/Manhua. Trình đọc/sửa (`ReaderPage` 207 chỗ) để 6E.
- Điện thoại: thêm nút thì logo + 3 nút bị xuống hai hàng (thiếu 1 px ở 375 px); nút Ủng hộ chỉ còn biểu tượng trái tim dưới 640 px, logo chữ 80 px dưới 400 px → một hàng ở cả 360 px và 375 px.

Kiểm tra (local): tải lại trang ở chế độ tối vẫn tối, body `rgb(15,17,23)`, không lỗi hydration trong console; "Theo máy" đổi ngay khi máy đổi sáng/tối; chụp trang chủ, trang truyện, tìm kiếm, tủ truyện, ủng hộ, trang đọc ở chế độ tối; trang chủ điện thoại ở cả sáng và tối. `tsc` sạch; lint không thêm lỗi mới (các lỗi `no-img-element`, `set-state-in-effect` là lỗi cũ).

## 11/12/2026 – Đợt 6B: thể loại, xếp hạng, cột Top, 3 chương mỗi ô

- `lib/genres.ts`: 42 thể loại/chủ đề/đối tượng có tên tiếng Việt và mã tag MangaDex (bỏ các tag nhạy cảm: gore, bạo lực tình dục, loạn luân, loli, shota) và 6 bảng xếp hạng.
- `/api/mangadex`:
  - `action=genre&slug=&sort=latest|popular&page=` (lọc `includedTags[]` hoặc `publicationDemographic[]`).
  - Danh mục mới `top-week`, `top-month` (theo dõi nhiều nhất trong các truyện có chương mới 7/30 ngày, dùng `updatedAtSince`), `top-rated`. Số trang tính theo tổng thật khi có bộ lọc.
  - Trang chủ trả thêm `top: {week, month, all}` (10 truyện mỗi bảng, kèm lượt theo dõi và điểm từ `/statistics/manga`).
  - `action=recent-chapters&ids=`: 3 chương mới nhất (khác số chương, bỏ chương chỉ có link ngoài) của tối đa 18 truyện, gọi 3 truyện một lúc. Trang chủ gọi sau khi đã hiện nên không chậm thêm.
- MangaDex không có lượt xem theo ngày/tuần, nên "Top tuần" ghi rõ là theo lượt theo dõi trong số truyện có chương mới 7 ngày qua.
- Thanh tím: Trang chủ, Thể loại ▾, Xếp hạng ▾, Chương mới, Manga, Manhwa, Manhua, Lịch sử, Theo dõi, Nguồn truyện, Giới thiệu. "Đề xuất" và "Truyện mới thêm" chuyển vào Xếp hạng. Bảng thả xuống nằm ngoài dải cuộn ngang nên dùng được trên điện thoại; bấm ra ngoài, Esc hoặc đổi trang thì đóng.
- Trang chủ: từ 1280 px chia 2 cột (lưới 5 cột, 15 truyện + bảng Top bên phải); hẹp hơn thì bảng Top nằm giữa hai lưới. Điện thoại 2 cột ẩn truyện thứ 15 cho chẵn hàng.

Số đo (local): Top tuần 01 One Piece 142,9 N theo dõi; Top tuần có 421 truyện (18 trang), Đánh giá cao 7512, Hành động 13124, Josei 2012 (84 trang). Chụp trang chủ sáng/tối, menu Thể loại (máy tính, điện thoại tối), Xếp hạng, trang Hành động, Top tuần. `tsc` sạch; lint không thêm lỗi (route.ts vẫn 33 lỗi `any` cũ).

## 12/12/2026 – Đợt 6C: tìm nâng cao, thẻ thể loại trên trang truyện

- `/api/mangadex?action=search` nhận thêm `genres`, `exclude` (slug trong `lib/genres.ts`), `status` (ongoing/completed/hiatus/cancelled), `origin` (ja/ko/zh), `sort` (relevance/latest/popular/rating/newest). Không có từ khóa nhưng có bộ lọc vẫn trả danh sách. Số trang giới hạn 416 vì MangaDex chỉ cho offset + limit ≤ 10000. Thể loại chọn nhiều = truyện có tất cả; đối tượng chọn nhiều = một trong số đó; đối tượng không loại trừ được.
- `/search`: bảng lọc (ô tên, sắp xếp, tình trạng, nước, 42 thể loại bấm 3 trạng thái chọn ✓ / loại trừ ✕ / bỏ). Bộ lọc nằm trên URL nên chia sẻ link, bấm Quay lại vẫn giữ. Điện thoại: bộ lọc gập dưới nút "Bộ lọc (n)". Kết quả dùng chung ô truyện có nút theo dõi. Bỏ `setState` trong effect (kết quả gắn với khóa URL).
- Menu Thể loại ▾ có lối vào "Tìm nâng cao".
- Trang truyện: thẻ có trong `lib/genres.ts` và đối tượng (Shounen…) bấm được, mở `/the-loai/[slug]`; thêm số người theo dõi và điểm từ `/statistics/manga` (`detail` trả `follows`, `rating`; `normalizeManga` trả thêm `tagIds`, `demographic`). Sửa lỗi "Thiếu manga id" bị hỏng mã.

Số đo (local): Hành động + Hoàn thành + Hàn, không Lãng mạn, theo dõi nhiều → 668 truyện (đầu: Solo Leveling); Chuyển sinh + Võ thuật + Đang ra + Trung, không Lãng mạn → 86; Shoujo không Lãng mạn, điểm cao → 1336; "one piece" → 29. Solo Leveling: 321.249 người theo dõi, ★ 9,32. Lần chụp đầu có 2 ảnh bìa 502 qua `/api/image-proxy`, gọi lại đều 200 (lỗi tạm thời, bộ chuyển ảnh không đổi). `tsc` sạch; lint `search/page.tsx` sạch, route.ts vẫn 33 lỗi `any` cũ.

## 12/12/2026 – Đợt 6D: phím ← → chuyển chương, nút báo lỗi

- `ReaderPage`: phím ← / → gọi `navigateWebtoonChapter(-1 / 1)` (qua ref để luôn dùng bản mới nhất). Bỏ qua khi con trỏ trong ô nhập/ô chọn/vùng sửa chữ, khi giữ Ctrl/Alt/Cmd/Shift, khi đang mở hộp thoại hoặc đang tải chương. Nút chương có `aria-keyshortcuts`; dòng gợi ý "Phím ← → để chuyển chương" chỉ hiện trên máy có chuột.
- `components/ReportChapterDialog.tsx`: nút "Báo lỗi" ở thanh trên (cạnh gợi ý phím) và cuối chương. Hộp thoại `<dialog>` (Esc để đóng, giữ focus bên trong): 4 loại lỗi (thiếu ảnh, dịch sai/chữ lệch, sai thứ tự/sai chương, khác) + mô tả ≤ 500 ký tự.
- `/api/report` (POST): kiểm tra dữ liệu, giới hạn 5 báo lỗi / 10 phút / IP (trong bộ nhớ từng máy chủ, không lưu IP), ghi `[Readora báo lỗi]` ra log và LPUSH vào Redis `rp:v1` (giữ 1000 báo lỗi mới nhất, 180 ngày). Xem trong Upstash: `LRANGE rp:v1 0 49`. Không có Redis thì chỉ ghi log.

Kiểm tra (local, chương 293 Omniscient Reader's Viewpoint): ← sang chương 292, → về 293; gõ ← trong ô tìm kiếm và trong ô mô tả không chuyển chương; → khi hộp thoại mở không chuyển chương. Gửi thử báo lỗi "dịch sai": thông báo "Đã gửi báo lỗi", log có đủ truyện/chương/trang/kiểu đọc. Dữ liệu sai → 400; lần gửi thứ 6 trong 10 phút → 429. Ở chương mới nhất bấm → không làm gì (như nút "Chương sau" trước đây). `tsc` sạch; lint `ReaderPage` giữ nguyên 13 lỗi / 9 cảnh báo cũ, file mới sạch. Không gửi báo lỗi thử lên bản Vercel để không ghi dữ liệu giả vào Redis thật.

## 12/12/2026 – Đợt 6E: trang đọc theo sáng/tối, cột phải trang chủ, đề xuất theo gu

- Trang đọc: `useMangaTranslator` trước đây giữ `theme = "dark"` cố định (`setTheme` không nơi nào gọi), nên bản sáng có sẵn trong `ReaderPage`/`PreviewCanvas` chưa bao giờ hiện. Nay `theme` lấy từ `useResolvedTheme()` (`lib/theme.ts`, đọc `<html data-theme>`). Cuộn dọc: màu khung theo màu nền đọc; nền đọc có thêm lựa chọn mặc định "Theo giao diện" (`auto`: sáng #f4f5f8, tối #000); ai đã chọn Đen/Xám/Trắng vẫn giữ. Thanh chương, nút kiểu đọc, cuối chương, hộp "Tùy chọn đọc", hộp "Báo lỗi", ô ảnh lỗi trong `LongStripReader` đều đổi màu theo.
- Trang chủ (≥1280 px): dưới bảng Top thêm "Truyện mới lên MangaDex" (8 truyện từ `sections.recentlyAdded`, link `/titles/recent`) và "Thể loại nổi bật" (16 thể loại + lối vào Tìm nâng cao).
- Đề xuất: `/api/mangadex?action=recommend&seeds=id:trọngSố,...`. Hạt giống = truyện trong tủ trên máy (theo dõi +3, đọc gần đây tới +2 giảm một nửa sau 30 ngày, số chương đã đọc tới +2; `lib/recommend.ts`). Máy chủ đọc thể loại + chủ đề của hạt giống → "gu" (thẻ phổ biến như Action/Comedy/Romance nhân 0,55), lấy ứng viên MangaDex có 2 thẻ gu mạnh nhất (AND) và có 1 trong 4 thẻ đầu (OR), xếp theo dõi nhiều; chấm điểm = độ khớp gu + 0,08 nếu cùng nước gốc + tối đa 0,12 theo độ phổ biến; bỏ truyện đã có trong tủ; chọn lần lượt và hạ 15 % điểm truyện quá giống truyện vừa chọn (Jaccard > 0,6) cho đa dạng. Mỗi truyện kèm lý do ("Giống “…”" hoặc "Hợp gu: …"). Tủ trống → "Đang thịnh hành" (theo dõi nhiều trong các truyện có chương mới 30 ngày). Không lưu gì lên máy chủ.

Kiểm tra (local): tủ có Omniscient Reader (theo dõi, vừa đọc) + Solo Leveling (đọc 5 ngày trước) → gu Quái vật · Phép thuật · Siêu nhiên · Chuyển sinh · Sinh tồn, 15 đề xuất (đầu: My Yandere Girlfriend…, Second Life Ranker, Yakuza Reincarnation, The New Gate…), không có hai truyện hạt giống. Tủ trống → 15 truyện thịnh hành (One Piece, SPY×FAMILY…). Ảnh bìa đề xuất tải đủ 15/15 khi cuộn tới. Chụp trang đọc sáng/tối (cuộn dọc, từng trang, hộp tùy chọn) và trang chủ sáng/tối/điện thoại. `tsc` sạch; lint `MangaDexHome`, `lib/recommend.ts` sạch (1 cảnh báo `<img>` cũ); `ReaderPage` 13 lỗi / 9 cảnh báo, `route.ts` 33 `any`, `useMangaTranslator` 3 / 7 — đều như trước.

## 12/12/2026 – Đợt 7A–7C: dịch cả trang có ngữ cảnh, giữ tên riêng, Gemini tùy chọn

Dữ liệu đo: câu OCR thật mà trình đọc gửi đi ở 2 chương Omniscient Reader bản tiếng Anh (262: 18 trang/159 câu; 259: 38 trang/106 câu). Chữ đều IN HOA, thứ tự đúng thứ tự đọc, nhiều câu bị chia sang 2 bong bóng.

- Nối bằng xuống dòng thường: Google vẫn dịch từng dòng riêng (bản gộp gần như y hệt bản lẻ). Thử 4 cách nối (" | ", "[1] ", " ¶ ", "- câu" mỗi dòng): dạng hội thoại "- câu" cho đại từ tự nhiên nhất và tách lại đúng.
- Dạng "- câu" trên 56 trang: tách đúng 44/44 trang nhiều câu; 105/253 câu khác bản dịch lẻ (phần lớn tốt hơn, vài câu kém hơn); gọi Google 44 lần thay vì 265; ~1,4 s/trang thay vì ~4,3 s.
- Chữ IN HOA làm Google dịch rất tệ. Đổi thành chữ thường kiểu câu trước khi dịch gộp: "IT HAS BEEN A WHILE, URIEL." lẻ "ĐÃ ĐÃ ĐƯỢC MỘT LẦN NÀY, URIEL." → nay "Đã lâu không gặp rồi, Uriel."; "LET'S FORGO THE INTRODUCTIONS." "HÃY BỎ LỠ LỜI GIỚI THIỆU." → "Hãy bỏ qua phần giới thiệu đi."; "SINCE SHE COMES EVERY DAY, SHE PROBABLY WILL." "VÌ SẼ ĐẾN MỖI NGÀY, NÊN CÓ THỂ SẼ SẼ ĐẾN." → "Vì cô ấy đến mỗi ngày nên chắc chắn cô ấy sẽ đến." Tách vẫn đúng 44/44.
- 7B: sau khi viết thường, tên bị viết thường ("yoo joonghyuk", "<eden>"). Thử thay tên bằng ký hiệu giữ chỗ (ZX0Q, [N0], Xyz0, "Nhân Vật A"): Google giữ ký hiệu nhưng câu dịch kém đi → không dùng. Cách dùng: từ Latin ≥ 3 chữ có trong câu gốc mà Google để nguyên trong bản dịch thì là tên riêng (trừ danh sách từ cảm thán/âm tiết Việt không dấu), viết hoa lại ở chính bong bóng đó và lưu `nm:v1:<mã truyện>` (tối đa 300 tên, 180 ngày); trang sau viết hoa tên đó ngay trong câu gốc. Kết quả: Yoo Joonghyuk, Biyoo, Asmodeus.
- 7C: hạn mức tra ngày 12/12/2026 (số từ blog, Google/Groq không công bố cố định): Gemini Flash-Lite ~15 lượt/phút, ~500 lượt/ngày; Groq ~100–1000 lượt/ngày/model. Chọn Gemini, mỗi trang 1 lượt và chỉ một lần cho mọi người đọc (bộ nhớ trang + cache trang). Bật bằng biến môi trường `GEMINI_API_KEY` (tùy chọn `GEMINI_MODEL`, mặc định `gemini-flash-lite-latest`; `AI_DAILY_LIMIT`, mặc định 400). Đếm lượt/ngày trong Redis `ai:v1:<ngày giờ PT>`. CHƯA chạy thử với khóa thật (máy local không có khóa).
- Trình đọc gửi `{ texts, context: true, series: <mã truyện> }`; `/api/translate-text` trả kèm `names`. Cache trang `pc:v1` → `pc:v2` (trang cũ dịch từng câu hết hạn dần; người đọc đầu tiên mỗi trang chạy Lens lại).

Kiểm tra: gọi API với 8 trang thật (200, 0,5–1,7 s/trang); trình đọc local chương 262: 17 lô `google-context` + 1 `google-single`, ảnh chụp bong bóng dịch đúng chỗ. `tsc` sạch; lint 3 file mới/sửa sạch.

## 12/12/2026 – Đợt 5I-2: chữ trên tranh màu

Đo trên local 3 chương màu bản tiếng Anh: Yāo Shén Jì ch.1 (manhua, 14 trang, 50 ô dịch), My Wife Is a Demon Queen ch.1 (manhua kiểu webtoon, 16 ô), Agyeogui Ending ch.64 (manhwa, 43 ô); chụp từng khung bản dịch + bản gốc.

- Bộ lọc thoại (5I-1): bỏ 34 mục, đọc lại từng mục, đều là quảng cáo/credit/tiêu đề/chữ vẽ tiếng Trung, Hàn/"Glare!"; không câu thoại nào bị bỏ nhầm. Bong bóng màu nhạt (tím, vàng nhạt) vẫn xếp chữ bình thường.
- Lỗi thật: lời dẫn viết thẳng lên tranh màu (chữ vàng viền nâu, không có bong bóng). Bước xóa chữ xếp loại "nền phức tạp" và tô lại CẢ khung chữ bằng màu lan từ xung quanh → mảng nhòe nâu che hình; chữ dịch đen có bóng mờ trắng trên nền nâu → rất khó đọc.
- Sửa `components/textEraser.ts` (chỉ nhánh nền phức tạp): tìm "màu chữ" bằng histogram màu (16 mức/kênh) — màu chiếm ≥ 0,4 % khung chữ và nhiều gấp ≥ 4 lần ở dải viền; thêm các điểm sát nét chữ (≤ 3 px) có màu hiếm ở viền hoặc nhiều trong khung hơn hẳn ở viền (ruột chữ nhạt, quầng sáng); chỉ tô lại các điểm đó, hình vẽ giữa các nét giữ nguyên. Lời dẫn dày nhiều dòng trên hình nhiều chi tiết (bản mở rộng phủ > 60 % khung và < 50 % viền khớp mặt phẳng màu) thì chỉ xóa nét chữ. Quay về tô cả khung khi: điểm chữ < 4 % hoặc > 60 % khung, còn > 8 % điểm màu lạ không dính nét chữ, hoặc còn > 6 % điểm rất tối/sáng chưa xóa (chữ đen viền trắng thuần, màu trùng viền khung tranh).
- `components/overlayPaint.ts`: miếng vá nền phức tạp → chữ dịch trắng viền đen 1 px 8 hướng (nền sáng, độ sáng trung bình ≥ 170 → chữ đen viền trắng); thêm `ErasePatch.luma`.
- Kết quả xem ảnh (trước → sau): Yāo Shén Jì trang 11 lời dẫn giữa trang từ mảng nhòe nâu thành hình áo choàng còn rõ, chữ đọc được; dòng "I END UP SURVIVING" trên nền trời xóa sạch như cũ (3 lần thử đầu còn vết quầng sáng, đã sửa); Demon Queen trang 3 "ANCIENT FIST ABILITY" (đen viền trắng) quay về tô cả khung, không còn chấm đen. Cỡ chữ ô dịch Yāo Shén Jì: nhỏ nhất 12,1 px, trung vị 16,6 px (màn 900 px). `tsc`, lint sạch.
- Còn: "「神工意匠」 sức mạnh của thần" giữ chữ Trung trong bản dịch; ảnh bìa credit có vài vết tô.

### Sửa thêm: bong bóng to bị để trống (Agyeogui Ending ch.64)

Bong bóng "WHAT KIND OF FAMILY ARE YOU FROM?…" (trang 2, sát mép dưới ảnh, nửa dưới nằm ở ảnh sau): chữ dịch thành một dòng dài 648 px ở mép trên bong bóng, trong bong bóng để trống. Xuất ảnh vùng tô loang ra xem thì thấy hai nguyên nhân:

- Khung chữ OCR là hình chữ nhật, góc của nó thò ra ngoài viền bong bóng elip. `findBubbleInterior` coi cả khung chữ là "nền" và bắt đầu loang từ mọi điểm trong khung, nên từ góc khung loang ra nền trắng của trang → "bong bóng" thành cả vùng tìm. Sửa: trong khung chữ cũng chỉ đi qua điểm cùng màu nền, và bắt đầu loang từ phần giữa khung (thu 20 % mỗi phía); không có điểm nào mới lấy cả khung như cũ. Nét chữ thành lỗ và bước lấp lỗ có sẵn lấp lại.
- Bong bóng bị cắt ở mép ảnh nên tâm hình tìm được không phải tâm bong bóng. Hình chạm mép trên/dưới của vùng tìm thì đánh dấu `shape.open`, và `layoutInShape` đặt khối chữ quanh tâm dọc của khung chữ gốc (vẫn giữ trong hình).
- Thử trước một cách khác (dựng "tường" từ ảnh ≤ 1000 px vì nghi viền mảnh bị mờ khi thu về 240 px): không đổi gì, đã bỏ.

Kết quả: bong bóng đó nay 2 dòng 22 px (437 × 53 px) trong bong bóng, đúng chỗ chữ gốc. So trước/sau cùng chương: Omniscient Reader ch.262 16 ô, cỡ chữ nhỏ nhất 20,5 px, trung vị 22 px — y hệt trước; Demon Queen ch.1 cỡ nhỏ nhất 21,5 px như trước; Agyeogui Ending không còn ô nào rộng > 600 px (trước 1). `tsc`, lint sạch.

## 12/12/2026 – Đợt 8A: gộp các dòng trong cùng bong bóng

Lương gửi ảnh truyện 4 khung "Guardian Tales – Kanterbury Days!" ch.24 (By the Book): bong bóng "IT SAYS / ENSURING THE / SAFETY OF / HEAVENHOLD / IS TOP PRIORITY!" thành 5 ô dịch riêng ("Nó nói", "Đảm bảo các", "Thiên đường"…), hai ô đè lên nhau.

- Nguyên nhân: `groupLensSegmentsStrict` (hàm gom dòng Lens thực sự dùng khi quét; `groupLensSegments` phía trên không được gọi) chỉ gộp hai dòng khi khoảng trống ≤ min(28 px, 0,9 × dòng cao hơn). Ảnh này rộng ~2000 px, dòng cao 35–46 px, cách nhau 29–38 px nên không dòng nào gộp được.
- Sửa: ngưỡng = max(8, min(3 % bề rộng trang, 1,1 × dòng thấp hơn)). Dùng dòng thấp hơn để khung Lens đã chứa 2 dòng không nới ngưỡng. Các điều kiện cùng cột, bề rộng gộp ≤ 1,35 lần giữ nguyên.
- Kết quả local, cùng chương: 41 → 18 đoạn gửi đi dịch, 6 → 0 cặp ô đè nhau; mỗi bong bóng thành một câu nên bản dịch cũng liền mạch hơn ("Nó nói đảm bảo an toàn cho thiên đường là ưu tiên hàng đầu!").
- Kiểm tra hồi quy (local, sau sửa): Omniscient Reader ch.262 16 ô (trước 16), Agyeogui Ending ch.64 41 ô (trước 41), Demon Queen ch.1 15 ô (các lần trước 14–16, Lens trả khác nhau), Yāo Shén Jì ch.1 29 ô; cả 4 chương 0 cặp ô đè nhau, không thấy đoạn nào gộp nhầm hai bong bóng. `tsc` sạch; lint của `useMangaTranslator.ts` vẫn 10 lỗi cũ như trước khi sửa.
- Trên Vercel trang này lấy từ cache trang chung (bản cắt dòng cũ đã lưu, SET NX giữ bản đầu tiên) nên chưa thấy thay đổi. Đổi khóa cache trang `pc:v2` → `pc:v3` như lần 7A: không xóa gì, người đọc đầu tiên của mỗi trang chạy Lens lại một lần, khóa cũ tự hết hạn sau 90 ngày.
- Còn trên trang này (đợt sau): tên truyện "BY THE BOOK" → "Bởi xương" và "READ RIGHT TO LEFT" vẫn bị dịch, "YEH" → "Ừ", vệt mờ quanh chữ hiệu ứng.

## 12/12/2026 – Đợt 8B: xóa chữ trên tranh không để mảng mờ

Ảnh Lương gửi: lời dẫn trên tranh ("Nghệ thuật nghiền nát Drago", "[Nắm đấm xoắn ốc]") và khung dẫn truyện bo tròn bị phủ một mảng mờ hình chữ nhật, mất cả viền khung.

- Nguyên nhân: `eraseTextPatch` (nền phức tạp) thử tách "màu chữ" theo tần suất màu; chữ đen/trắng (màu cũng có nhiều ở viền, nền) không tách được → tô lại cả khung chữ (nới thêm margin) bằng màu lan từ xung quanh → mảng nhòe, đè lên viền khung thoại và nét vẽ.
- Sửa: thêm bước tách nét theo độ sáng trước bước tô cả khung. Vùng dòng chữ = từng khung dòng Lens (`textBoxes`, nay truyền vào `eraseTextPatch`) nới 0,35 cỡ dòng. Ngưỡng Otsu trên vùng đó chia tối/sáng; mảng liền nào nằm trọn trong vùng dòng chữ và không cao quá 1,35 dòng là nét chữ (chữ đen: mảng tối; chữ trắng viền đen: viền + ruột). Nét vẽ, vạch tốc độ, viền khung chạy ra ngoài vùng nên giữ nguyên. Phủ 3–70 % vùng dòng chữ thì dùng, không thì mới tô cả khung như cũ. `patch.method` ghi cách đã dùng (`color` / `glyph` / `box`), bản dev log `[Readora xóa chữ]`.
- Lượt 1 lấy mảng "≥ 60 % trong khung chữ gộp": khung OCR rộng hơn chữ (phần trống dưới lời dẫn) nên vẫn xóa nhầm mẩu vạch tốc độ thành đốm trắng; lượt 2 đổi sang vùng dòng chữ Lens.
- Đo (local, đếm khung chữ nền phức tạp): truyện yêu tinh "Dwarf no Saikyou Kenshi…" ch.1: trước 50/51 tô cả khung, nay 50 tách nét + 1 theo màu, 0 tô cả khung. Yāo Shén Jì ch.1: 49 tách nét + 5 theo màu (trước 49 tô cả khung) — hai khung dẫn truyện bo tròn giữ được viền. Truyện 4 khung ch.24: 12 tách nét. Agyeogui Ending ch.64: 6 tách nét + 2 theo màu, ảnh gần như không đổi. Số ô dịch không đổi (29, 41, 10), 0 cặp đè nhau. `tsc`, lint `textEraser.ts` sạch.
- Còn: chữ gốc dính vào viền bong bóng (truyện 4 khung, mép trái "I ASKED YOU…") bị coi là nét vẽ nên còn sót mẩu nét; chữ đen viền trắng trên vạch tốc độ để lại viền trắng (giống kiểu chữ gốc, chữ dịch nằm trên đó).

## 12/12/2026 – Đợt 8C: không dịch tiêu đề, chữ hiệu ứng, chữ trang bìa

Ảnh Lương gửi: tiêu đề "BY THE BOOK", dòng "READ RIGHT TO LEFT", tiếng cười "HEH HEH", "YEH YEH" ở truyện 4 khung bị dịch và phủ mảng mờ; trang bìa truyện yêu tinh có câu giới thiệu xếp dọc bị phủ ô dịch nằm ngang.

- Sửa trong `components/sfxFilter.ts` (`classifyNonDialogue`), không đổi chỗ gọi:
  - Thêm mẫu: dòng hướng dẫn đọc ("READ RIGHT TO LEFT", "left to right"…), dòng bản quyền ("©", "All rights reserved").
  - Thán từ/tiếng cười một đến ba chữ (heh, hehe, yeh, hmm, huh, ugh…) tính là tượng thanh yếu → chỉ bỏ khi nằm trên hình (vòng quanh chữ không phải nền phẳng); có dấu hỏi ("HUH...?") thì giữ vì là câu hỏi lại.
  - Lý do mới `tieu-de`: chữ to bất thường, ≤ 6 từ, không có ! ?, tâm nằm ở 15 % trên cùng trang.
  - Lý do mới `trang-bia`: trang có tổng ≥ 5 chữ Nhật/Hàn/Trung với dòng dày > 6 % bề rộng (tên truyện vẽ to, Lens có thể tách thành nhiều đoạn ngắn) → chữ Latin trên trang đó nằm đè lên hình thì bỏ. Lens không trả góc xoay của dòng chữ, nên chữ xoay dọc trên bìa được nhận ra theo trang bìa chứ không theo hướng chữ.
- Lượt 1: "HUH...?" trong ORV và truyện yêu tinh bị bỏ nhầm → thêm điều kiện dấu hỏi. Bìa thứ hai của truyện yêu tinh (tên truyện bị tách "ドゥーフの", "最強拳力") chưa được nhận là bìa → đổi sang cộng dồn số chữ.
- Đo (local): truyện 4 khung ch.24: 18 → 11 đoạn gửi dịch, 10 → 7 ô dịch (bỏ tiêu đề, READ RIGHT TO LEFT, 3 × YEH, HMM; HEH HEH nằm chung với tiêu đề). Truyện yêu tinh ch.1: bỏ 2 câu giới thiệu trên bìa, "HUH...?" giữ. ORV 16 ô, Agyeogui Ending 41, Demon 15, Yāo Shén Jì 29 (bỏ thêm tên truyện tiếng Anh trên bìa) — số ô dịch không đổi ngoài các chữ kể trên, 0 cặp đè nhau. Bộ thử chữ cũ 31/31 và 20/20 đúng, `tsc` và lint sạch.
- Còn: "¡READ IT ALL NIGHT!" vẽ trên tranh truyện 4 khung vẫn dịch (là câu có nghĩa); chữ chú thích trên tranh vẫn dịch theo mặc định. Không cần đổi khóa cache trang: bộ lọc chạy lại trên máy khi đọc từ cache.

## 12/12/2026 – Đợt 8D: cỡ chữ và độ đậm theo chữ gốc

Ảnh Lương gửi: chữ gốc đậm nhưng chữ dịch mảnh; cỡ chữ dịch không giống chữ gốc (tiếng hét to bị thu nhỏ).

- Nguyên nhân: cỡ chữ dịch tính từ khung chữ chia số dòng rồi chặn cứng ≤ 22 px (trong bong bóng còn nâng tới 1,3 × cỡ sàn) → chữ gốc to cỡ nào cũng ra ~17–22 px; Patrick Hand chỉ có độ đậm 400.
- Sửa:
  - `components/sourceTextStyle.ts` (mới): `measureSourceText` đo cỡ chữ gốc (cạnh ngắn trung vị của dòng Lens) và độ dày nét / chiều cao dòng (Otsu trong khung dòng, nét = lớp ít điểm hơn, độ dày tại mỗi điểm = min đoạn ngang/dọc, lấy trung vị; đo tối đa 4 dòng). Chạy trên trình duyệt ở cả lần quét mới và trang lấy từ cache, gắn vào `overlay.sourceStyle`, không lưu cache dùng chung.
  - `overlayLayout.ts`: có `sourceStyle` thì cỡ ưu tiên = 1,2 × dòng gốc trên màn hình (khung dòng Lens chỉ cao cỡ thân chữ in hoa, chữ hoa Patrick Hand cao ~0,7 cỡ phông), tối thiểu 12 px, tối đa 8 % bề rộng trang; trần trong bong bóng = cỡ đó (chỉ nâng tới 1,15 × cỡ sàn). Không có thì như cũ.
  - Độ đậm: đo thật chữ thoại thường (truyện yêu tinh) 0,15–0,19 dòng, chữ đậm (truyện 4 khung) 0,17–0,28 → chồng nhau nên không chia ngưỡng; chữ dịch được tô viền cùng màu `-webkit-text-stroke` = (độ dày − 0,13) × 0,6 em, tối đa 0,06 em (`sourceStrokeEm`).
- Lượt 1 nhân 0,9 × dòng gốc: chữ dịch truyện 4 khung nhỏ hẳn đi → đổi sang 1,2.
- Đo (local): truyện 4 khung: chữ dịch đậm, cao gần bằng chữ gốc. Webtoon (ORV, Agyeogui Ending): cỡ trung vị 22 → 31 / 37 px (chữ gốc webtoon vốn to, vẫn nằm trong bong bóng); Yāo Shén Jì 16,6 → 17,1 px. Tiếng hét "Mất trí nhớ!?", "Là tôi!!" to như bản gốc. Không ô nào đè nhau; vài ô bị đánh dấu "tràn" vài px nhưng vẫn trong bong bóng. `tsc`, lint các file sửa sạch.
- Còn: chưa có phông chữ Việt đậm kiểu truyện tranh riêng (đang tô viền để giả đậm); chế độ từng trang dùng chung cách tính này.

## 12/12/2026 – Đợt 9A: sửa lỗi giao diện trên web thật

Ảnh Lương gửi (dich-truyen-nu.vercel.app): bảng Thể loại/Xếp hạng không có nền, chữ đè lên "Đọc tiếp" và ảnh bìa; cuộn trang chủ thì đầu trang trong suốt đè lên ảnh; chọn "Sáng" vẫn tối; trang Ủng hộ trông dở dang; trang chủ tải chậm.

- Nguyên nhân chung của 3 lỗi đầu: **mã nguồn đúng, bản build trên Vercel sai**. Tệp CSS đang chạy (`3qh5y7hivdaq3.css`, build 14:13 UTC 12/12) không có lớp nào trong `app/globals.css` mới (0 lần `.bg-surface`, 0 lần `data-theme`) mà vẫn còn `:root{--background:#0a0a0a}` của mẫu create-next-app cũ, trong khi JS cùng bản build là bản mới (có nút "Theo máy", "Đề xuất cho bạn"). Build ở máy từ cùng commit ra CSS đúng (`.bg-surface` 4, `data-theme` 19). Next 16.3 bật mặc định `experimental.turbopackFileSystemCacheForBuild` và Vercel khôi phục `.next/cache` giữa các lần build → nhiều khả năng CSS Tailwind bị lấy lại từ cache cũ (chưa xác minh trên Vercel vì công cụ Vercel cần cấp quyền nhóm).
- Sửa:
  - `next.config.ts`: `experimental.turbopackFileSystemCacheForBuild: false`.
  - `ReadoraHeaderWithSources.tsx`: cú bấm ra ngoài bảng thả xuống chỉ đóng bảng, không mở luôn thẻ truyện nằm dưới (trước: bấm ra ngoài là vào trang truyện).
  - `app/support/page.tsx`: làm lại theo kiểu thẻ (giới thiệu + 3 ý dùng tiền, khung chọn số tiền 6 mức + ô nhập, tên/lời nhắn, nút ủng hộ); số tối thiểu 1.000đ khớp API; luồng PayOS giữ nguyên, không tạo thanh toán thử.
  - Trang chủ: `app/page.tsx` thành server component gọi `preload("/api/mangadex?action=home", {as: "fetch"})`; phần dùng `useSearchParams` chuyển sang `app/HomeEntry.tsx`, fallback của Suspense là `MangaDexHomeShell` (đầu trang + khung chờ theo màu sáng/tối) thay cho `<main bg-[#151515]>` trống; `MangaDexHome` nhớ dữ liệu trang chủ ở localStorage `readora-home-cache-v1` 30 phút, lần sau vẽ ngay rồi làm mới ngầm.
- Đo:
  - HTML tĩnh trang chủ: trước chỉ có `<main>` trống nền đen (`BAILOUT_TO_CLIENT_SIDE_RENDERING`); nay có đầu trang, thanh danh mục, khung chờ.
  - Lúc bắt đầu gọi API trang chủ (tính từ lúc mở trang): web thật 414–1132 ms (đợi JS chạy); bản mới ở máy 17 ms (preload, fetch dùng lại đúng 1 yêu cầu).
  - Lần mở sau: thẻ truyện hiện ngay từ dữ liệu nhớ, không đợi API.
  - API trang chủ trên web thật: 0,25–0,43 s, 188 KB (41 KB nén); ảnh bìa qua proxy đã được CDN cache (X-Vercel-Cache HIT, s-maxage 1 năm) → không phải nút thắt. JS trang chủ ~196 KB nén (React + Next chiếm phần lớn).
  - FCP/LCP đo trong khung trình duyệt bị ẩn nên không tin cậy, không ghi.
- Kiểm tra (bản build production ở máy, cổng 3011): menu Thể loại/Xếp hạng nền đặc (trắng / #181b24), z-index 40, đóng bằng Esc và bấm ra ngoài; Sáng/Tối/Theo máy đổi đúng trên trang chủ, chi tiết truyện, `/support`, `/tu-truyen`, `/the-loai/hanh-dong`; đầu trang dính có nền đặc khi cuộn; điện thoại 375 px. `tsc` sạch; lint các tệp sửa không có lỗi mới (2 lỗi `set-state-in-effect` ở dòng 40/43 của header có từ trước).
- Còn: phải build lại trên Vercel mới hết lỗi trên web thật (đẩy lên `ca-nhan` main hoặc Redeploy bỏ cache). Mở thẳng liên kết trang đọc (`/?reader=1…`) sẽ thấy khung trang chủ chớp một lúc trước khi trang đọc tải.

## 12/12/2026 – Đợt 8E: chữ dịch lấp chỗ trống trong bong bóng

Lương góp ý (ảnh truyện 4 khung trên Vercel sau 8D): chữ dịch nhỏ, bong bóng còn dư nhiều khoảng trống ở dưới; muốn chữ to ra cho vừa khít, dư một chút.

- Nguyên nhân: 8D đặt trần cỡ chữ trong bong bóng đúng bằng cỡ chữ gốc → bản dịch tiếng Việt ngắn hơn chỉ chiếm ~50–60 % chiều cao bong bóng.
- Sửa (`components/overlayLayout.ts`, chỉ nhánh `fitBubble` — cả hai chế độ đọc dùng nhánh này):
  - Trần = 1,5 × cỡ chữ gốc (tối đa 8 % bề rộng trang), không nhỏ hơn 1,3 × cỡ sàn; vẫn chọn cỡ lớn nhất còn vừa nên câu ngắn không phình quá 1,5 lần.
  - Khối chữ chiếm tối đa 88 % chiều cao trong bong bóng (`BUBBLE_FILL`), chừa lề trên/dưới.
  - Khối chữ không được nới quá khung chữ gốc 35 % chiều cao mỗi phía: lượt đầu chương Agyeogui Ending ch.64 có hai bong bóng vẽ chồng, vùng tô loang của bong bóng trên lấn sang bong bóng dưới → chữ to ra đè lên nhau (1 cặp); thêm giới hạn này thì hết.
- Đo (local, cỡ chữ trung vị): truyện 4 khung 19 → 24 px (0 cặp đè, 0 tràn); Agyeogui Ending 37 → 51 px, 0 cặp đè; truyện yêu tinh 14,8 → 20,2 px; ORV 31 → 43 px; Yāo Shén Jì 17,1 → 18,2 px. "Ô tràn" công cụ đo báo là lệch 3–4 px chiều cao do dấu tiếng Việt, mắt không thấy. Cỡ điện thoại (375 px): chữ vẫn đọc được.
- Còn: ô không tìm được hình bong bóng (bong bóng chạm khung tranh, ví dụ "Điều 1.1…", "Tôi yêu cầu bạn…" ở truyện 4 khung) vẫn xếp theo khung chữ gốc nên chưa lấp được; trên điện thoại các ô này dùng cỡ sàn và hơi lấn ra mép bong bóng.

## 13/12/2026 – Đợt 10A: giữ nguyên trang ghi công, trang tái bản và tên chiêu

- Đọc các dòng OCR gốc trước bước lọc Latin và gộp dòng. Trang ghi công cần nhiều vai trò khác nhau cùng một cụm bố cục. Trang tái bản cần dấu hiệu xuất bản, chữ CJK dọc trên tranh và thiếu bằng chứng thoại rõ. Với trang xen thoại, giữ lời thoại và chỉ bỏ nhãn ghi công hoặc quảng cáo đủ rõ.
- Theo mã truyện *Adventurer Life After Defeating the Final Boss*, giữ nguyên nét chữ của cụm tên chiêu đứng riêng “MAGNA FLAME HEXA BLAST” của KDT Scans và biến thể “Hexa Flame Magna Explosion” trong bàn giao.
- Đổi cache overlay trang sang `pc:v4`. Cả GET và POST gửi phiên bản, URL GET tách phản hồi v4 khỏi phản hồi cũ tại CDN. Chỉ lưu overlay rỗng khi đã nhận diện rõ trang ghi công hoặc quảng cáo. Lỗi OCR và kết quả rỗng do lọc riêng từng vùng được quét lại ở lần sau. `tp:v1` giữ nguyên vì 10A chỉ đổi danh sách gửi dịch.
- Kiểm tra local trong Chrome với Lens thật và phản hồi dịch giả lập. Chương 1 của KDT: trang 1 từ 13 đoạn gửi dịch xuống 0, không miếng vá. Trang 4 tái bản từ 22 đoạn gửi dịch, 24 ô và 15 cặp đè nhau xuống 0. Trang 10 giữ nguyên tên chiêu và còn 1 ô dịch khác, trước đó có 2 ô. Trang thoại số 2 có 8 ô. *Guardian Tales – Kanterbury Days!* ch.24 có 11 ô. *Villains Are Destined to Die* ch.64 có 4, 10 và 6 ô trên ba trang đầu. Cả ba mẫu thoại có 0 cặp ô đè nhau.
- Kiểm tra route local ứng với GET/POST v3 và v4, đồng thời mô phỏng cache hit trang KDT trong trình duyệt (0 ô, 0 miếng vá). Chưa xác minh Redis/CDN thật. Dữ liệu mô phỏng bao gồm trang ghi công xen thoại, tái bản xen thoại, vai trò lặp, thoại Nhật viết dọc và tên chiêu ngoài bộ truyện. TypeScript đạt. Lint giữ nguyên số lỗi và cảnh báo nền.

## 13/12/2026 – Đợt 10B: chỉ xóa nét chữ gốc

- Trên nền phẳng/chuyển sắc, dò nét liên thông theo từng dòng Lens, cần có lõi chữ đủ tương phản và nằm trong vùng chữ nới nhẹ. Loại đường viền hoặc nét tóc chạy qua vùng OCR và đốm sáng rời. Chỉ khử răng cưa sát nét được chấp nhận. Miếng vá có alpha bằng 0 ngoài mặt nạ, tránh việc một ô dán lại chữ mà ô bên cạnh đã xóa.
- Nền phức tạp vẫn thử tách theo màu và tách nét theo độ sáng. Nếu cả hai đều thiếu bằng chứng, giữ ảnh gốc. Cả hai chế độ đọc tự dịch Lens dùng chữ có viền trên nền trong suốt, kể cả khi không tạo được miếng vá. Cách vẽ ô nhập tay giữ nguyên. `pc:v4` giữ nguyên vì miếng vá luôn dựng lại ở client.
- Dùng ảnh gốc chương 1 của KDT Scans và cùng câu dịch giả lập để chụp trước/sau. Ảnh 4 (trang 17) có 2.882 điểm đổi trước khi sửa và 0 sau sửa trong dải mép tóc được đo (64 × 164 px). Dải viền trái có 0 điểm đổi. Ảnh 9 (trang 2) có 175 điểm tối dưới ngưỡng 200/255 còn sót trong hai vùng đầu dòng được đo trước khi sửa, sau sửa còn 0. Viền phải và góc bậc của ô thoại đều có 0 điểm đổi sau sửa.
- Kiểm tra lại cache hit mô phỏng và quét Lens trên cả hai trang: dữ liệu PNG miếng vá trùng nhau, không gọi dịch khi cache hit. Hồi quy local trên *Guardian Tales – Kanterbury Days!* ch.24 và hai trang hiển thị đầu của *Villains Are Destined to Die* ch.64: 11 ô và 14 ô, 0 cặp đè. TypeScript đạt và không thêm lỗi/cảnh báo lint. Chưa commit hoặc push.

## 13/12/2026 – Đợt 10C: Giữ bản dịch trong bong bóng

- Dò nền từ vùng liên thông chiếm nhiều diện tích giữa khung OCR. Quầng sáng cho phép thay đổi màu từ từ trong giới hạn. Thu hẹp khe thông và co mặt nạ để chừa viền răng cưa. Vùng chạm mép ảnh cắt bị chặn theo các dòng OCR ở phía có nguy cơ loang, bỏ dòng biên bất thường khi đủ dữ liệu.
- Hai chế độ đọc đo chiều rộng và phần nét từng dòng, tính cả dấu và khoảng hở cho viền chữ. Chỉ dùng vùng theo hình bong bóng, hình chữ nhật nằm trong mặt nạ hoặc khung OCR thu vào trong. Khi chữ không xếp được, giữ ảnh gốc ở vùng đó. Hình học vẫn tính lại phía trình duyệt, nên giữ `pc:v4`.
- Kiểm tra local bằng Lens thật, dùng cùng câu dịch trước/sau. Ảnh 2 ở ch.1 trang 24, ảnh 5 và 6 ở trang 14. Trên bốn bong bóng mẫu, số dòng có hộp nét chạm/vượt vùng an toàn khoanh trong viền giảm từ 12 xuống 0 ở viewport máy tính 1.180 px và từ 13 xuống 0 ở viewport điện thoại 390 px. Khoảng hở nhỏ nhất lần lượt 4,9 và 4,2 px hiển thị. Bong bóng trên ảnh 6 dùng khung OCR dự phòng và có cỡ nhỏ nhất 7,8 px ở điện thoại.
- Chữ gốc in đậm dính thành nét dài ở ảnh 5 được nhận đúng khi vẫn nằm trong khung dòng OCR. Kiểm tra lại ảnh 4 và 9 của 10B cho PNG miếng vá trùng khớp. Truyện 4-koma ch.24 có 11 ô và ba trang webtoon ch.64 có 20 ô, 0 cặp ô đè. Kiểm tra mở lại từ cache mô phỏng và chế độ từng trang trên hai trang mẫu. TypeScript đạt, không thêm cảnh báo lint.

## 13/12/2026 – Đợt 10D · Gộp lời thoại và rà dấu ngoặc kép

- Ảnh 3 nằm ở trang 23 chương 1 bản KDT Scans. Lens tách riêng “MIGHT” vì chữ lớn, lệch sang phải so với phần thoại. Vùng sáng khép kín xác nhận cả hai đoạn cùng bong bóng. Hai ô trong mẫu trở thành một ô và giữ đủ 5 khung OCR. Mặt nạ xóa nét trên nền phức tạp tính theo chiều cao từng dòng khi nét nằm trọn trong khung của dòng lớn.
- Câu đã duyệt của truyện hiển thị “Might! Cậu cần được chữa lành ngay…!”. Gợi ý dịch giữ tên Might và thuật ngữ “nghề nghiệp”. Chuẩn hóa dấu nháy có cặp cho bản tiếng Việt, giữ dấu nháy trong tên. Các mẫu kiểm tra vẫn giữ “bạn” và cặp “anh/em” khi phù hợp.
- Dùng `tp:v2` và `pc:v5`. Hai khóa có mã truyện và phiên bản bảng thoại. Khi Gemini đang bật mà phải dùng Google dự phòng, trả bản dịch cho người đọc và bỏ qua việc ghi cache trang để Gemini có thể thử lại lần sau.
- Kiểm tra local với ảnh gốc và Lens thật, bản dịch thử nghiệm. Trang 23 từ 7 xuống 6 ô dịch, trang 2 vẫn 8 ô, trang 17 vẫn 1 ô. 4-koma có 11 ô, ba trang webtoon có 4, 10 và 6 ô. Lượt nạp lại cache giả lập cho ảnh chụp trùng lượt quét mới. Các ca API giả lập đã kiểm tra sai số kết quả, Gemini lỗi rồi phục hồi, giảm xuống dịch từng câu, tách bộ nhớ theo truyện và phiên bản. Chưa kiểm tra Gemini, Redis hoặc CDN thật.
- Ảnh đối chiếu `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-10D-20261213-172850\anh-3-doi-chieu-10D.png`.

### 13/12/2026 · 10D · Dịch theo vai trong từng bong bóng

- Bỏ câu tiếng Việt đặt sẵn cho ảnh 3. Máy chủ xác định vai đã đối chiếu theo mã ảnh và tọa độ bong bóng. Gemini nhận vai theo thứ tự từng ô để xử lý khi người nói thay đổi. Với Google, gửi mệnh đề nguyên văn để dịch, giữ tên người được gọi và chỉnh đại từ ngôi hai khi đã xác định vai. Ô chưa rõ vai giữ cách dịch của nhà cung cấp.
- Gom kết quả theo thứ tự ô, để câu OCR trùng nhau ở hai vị trí vẫn có thể mang hai cách xưng hô. Tách cache theo vai đã xác định và nâng phiên bản `tp:v3`, `pc:v6`.
- Chrome cục bộ với Lens và Google Dịch thật đã kiểm tra các trang 2, 14, 23 và 24 của chương 1 KDT Scans. Ảnh 3 dịch thành “Might! Cậu cần được chữa lành ngay lập tức...!” và dùng dấu ngoặc kép cho “nghề nghiệp”. Kiểm tra giả lập thêm các vị trí trùng câu, vai khác, đổi truyện, Gemini lỗi và phục hồi.

## 23/12/2026 – Đợt 10E · Sửa lùi chất lượng sau Đợt 10

- Đo Đợt 10 trên bản thử: 4-koma trung vị cỡ chữ 16,3 px (8E: 24), webtoon 45 px, còn sót chữ gốc, ghi chú "TL/N" hiện 4,5 px, dòng tên truyện vẫn bị dịch.
- Nguyên nhân chính: `findBubbleInterior` cắt khe hẹp cả bên trong khung chữ nên chữ đậm dày đặc chặn đường loang, trả `null` (lỗi `center`). Sửa: trong khung chữ chỉ cần điểm đủ điều kiện, tâm khung rơi vào nét chữ thì lấy điểm nền gần nhất trong lõi. 4-koma nhận được 9/11 bong bóng.
- Xếp chữ: sàn cỡ chữ `max(9 px, 0,9 × cỡ tối thiểu)`, thử cả hình bong bóng và khung chữ nhật an toàn rồi lấy bản cho chữ to hơn; khung chữ nhật được nới tới 80 % chiều cao khung OCR mỗi phía (hình tô loang giữ 35 %).
- Xóa chữ: có bong bóng nền sáng thì ép nền phẳng theo màu bong bóng, nới dải dò nét (0,9 × chiều cao dòng hai bên) và tô sạch phần lõi bong bóng giao vùng các dòng (`method: 'bubble'`).
- Lọc: thêm mẫu TL/N, T/N, "Translator's note". Tên truyện: API chi tiết trả `altTitles`, trình đọc nhớ theo mã truyện, bộ lọc chờ tối đa 2,5 s; khớp theo từ hoặc theo từ mang nghĩa (≥ 5 từ, ≥ 60 %) để bắt tên nhóm dịch tự dịch lại.
- Đo local (Lens + Google thật, không Redis/Gemini): KDT trang 0–9 có 29 ô, 0 đè, 0 tràn; trang ghi công, trang tái bản, "MAGNA FLAME HEXA BLAST", TL/N và dòng tên truyện đều bỏ qua. 4-koma 10 ô, trung vị 19,6 px. Webtoon trang 0–3 có 27 ô, trung vị 45 px, không sót chữ. Còn sót 3 chữ cái dính viền ở 4-koma ("U", "TH", "C") và vài ô ngắn nhỏ (12–13 px).
- Sao lưu trước khi sửa: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-10e-2026-12-22T22-06-16\`.

## 23/12/2026 – Đợt 10F · Khung kể chuyện bậc thang

- Lỗi: trang 4 KDT có hai khung chữ nhật chồng nhau (trên lệch phải, dưới lệch trái). Bước gộp 10D thấy hai khối chữ cùng một vùng trắng khép kín nên gộp thành một ô căn giữa; 3 dòng cuối tràn ra phần tranh.
- Sửa: `groupLensSegmentsStrict` ghi lại chỗ nối nhờ vùng trắng (`blockStarts`). Khi dựng overlay, `splitSteppedBlocks` tách lại nếu hai khối liền nhau đều có ≥ 2 dòng và tâm lệch nhau > 15 % bề rộng khối rộng hơn. Bản dịch cả câu được `splitTranslationByRatio` cắt ở ranh giới từ theo tỉ lệ số chữ gốc (ưu tiên sau dấu câu); mỗi phần là một overlay với khung chữ, mặt nạ xóa và vùng bong bóng riêng, các phần còn lại làm vật cản.
- Đo local (Lens + Google thật): KDT trang 0–32 không đè, không tràn; tách đúng 2 chỗ (trang 4 khung bậc thang, trang 27 bong bóng có chữ gốc xếp hai khối lệch). Trang 22 (ảnh 3 của 10D, "Might! Cậu cần được chữa lành…") vẫn một ô. 4-koma 10 ô, webtoon 4/10/5/8 ô như 10E.
- Còn lại: hai phần của một câu có thể khác cỡ chữ (trang 27: 18 và 23 px); ô "Đó là tôi…" trang 1 còn vệt xám rất mờ và chữ hơi nhỏ so với chữ gốc; trang bìa (trang 2) vẫn dịch đoạn giới thiệu đè lên tranh.
- Bản thử Vercel lần đầu vẫn trả ô gộp vì trang đã nằm trong `pc:v6`; nâng `PAGE_CACHE_VERSION` lên `v7`. Bộ nhớ dịch cả trang `tp:v3` không đổi (cùng chữ gửi đi) nên lượt quét lại không gọi thêm dịch.
- Sao lưu: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-10f-2026-12-23T09-06-53\`.

## 23/12/2026 – Đợt 11 · Trang chủ và xếp hạng

- 11A: `/api/mangadex?action=hero-extra&ids=…` (tối đa 12 truyện) lấy mô tả gốc từ MangaDex ở máy chủ (không nhận chữ từ trình duyệt để route không thành máy dịch công khai), làm sạch bằng `cleanDescription` (`lib/viDescriptions.ts`), dịch `googleTranslate` 3 yêu cầu song song, lưu Redis 30 ngày. Đo local (không Redis): 10/10 mô tả đã dịch, 5,4 s lần đầu; tải sau khi trang đã hiện nên không làm chậm trang chủ. home-primary vẫn 17,4 KB.
- 11B: cột phải khung nổi bật (≥ 1024 px) hiện điểm MangaDex, lượt theo dõi, tình trạng + nút Đọc ngay / Theo dõi; điện thoại giữ bố cục cũ. Bỏ hàng thẻ "Truyện mới nổi bật" bị CSS ẩn: số thẻ trên trang chủ 40 → 30, không lỗi console.
- 11C: `lib/trending.ts`. Ứng viên = 100 truyện nhiều theo dõi có chương mới 30 ngày + 50 truyện tạo trong 60 ngày; thống kê gọi theo nhóm 100. Không có Redis thì trả ngay cách xếp cũ (local: recommend 5,5 s → 0,7 s). Ngày đầu chỉ chụp ảnh, từ ảnh chụp thứ hai (≥ 20 giờ) mới xếp theo mức tăng; API trả `basis: 'growth' | 'follows'` để trang chủ ghi đúng lời giải thích.
- 11D: đối chiếu `order[rating]` của MangaDex với `rating.bayesian` trong /statistics: thứ tự trùng điểm Bayes, nên giữ nguyên.
- 11E: sửa "Redora" ở trang Giới thiệu.
- Lint: route.ts giữ 35 lỗi cũ (thêm kiểu `MangaDexItem` thay cho `any` ở phần mới). Sao lưu: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-11-2026-12-23T09-54-05\`.

## 23/12/2026 – Đợt 12 · Việc nhỏ (mô tả, cỡ chữ, trang bìa, tìm tiếng Việt)

- 12C: `isChapterCoverPage` (sfxFilter) bật `coverPage` khi trang có dòng "CHAPTER N" (hoặc 第N話, 제N화) và dòng ghi công tác giả/họa sĩ. KDT trang 2: từ 4 ô xuống 2 ô (chỉ còn 2 bong bóng thoại); đoạn giới thiệu và "NEW SERIALIZATION!!" bỏ qua với lý do `trang-bia`.
- 12B: lần đo đầu không có tác dụng vì `createOverlayId` là UUID ngẫu nhiên và được gọi trong vòng lặp, mỗi phần nhận một mã khác. Sửa: tạo mã một lần trước vòng lặp. Sau sửa: trang 4 hai phần 23,9 / 23,9 px (trước 23,9 / 26,3), trang 27 18,3 / 18,3 px (trước 18,3 / 22,9). `splitGroup` được lưu trong cache trang, nên nâng `pc:v8` (bản dịch `tp:v3` không đổi).
- 12A: KDT có mô tả tiếng Việt và nút chuyển bản gốc; local không Redis mất ~2–5 s lần đầu, tải sau khi trang đã hiện.
- 12D: "chuyển sinh thành slime" → "reincarnated into slime" → tìm "reincarnated slime": 14 kết quả, 3 đầu là "That Time I Got Reincarnated as a Slime". "thợ rèn" → "blacksmith": 21 kết quả. "One Piece" không dịch: 29 kết quả như cũ. Lần đầu thử giữ kết quả tìm bằng từ gốc ở đầu danh sách thì ra truyện không liên quan ("Renako"), nên chỉ giữ khi tên chứa đủ từ khóa (bỏ dấu khi so).
- Đối chứng: 4-koma 10 ô, webtoon 4/10/5/8 ô như trước; 0 đè, 0 tràn. tsc 0 lỗi; lint không thêm lỗi (route.ts giữ 35).
- Lưu ý: dùng curl trong Git Bash gửi chữ có dấu bị hỏng mã ("chuy?n"); kiểm tra API tìm kiếm bằng Node fetch.
- Sao lưu: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-12-2026-12-23T10-18-08\`.

## 23/12/2026 – Đợt 13 · Dịch trước chương kế tiếp

- `components/pageCache.ts`: bộ nhớ trang trong trình duyệt (Map, tối đa 300 trang, khóa = phiên bản cache + mã trang + ngôn ngữ + truyện + phiên bản bảng thoại). `saveCachedPage` ghi vào đây trước khi gửi máy chủ; `loadCachedPage` đọc ở đây trước khi hỏi /api/page-cache. Có tác dụng cả khi máy chủ không có Redis.
- `components/ReaderPage.tsx`: tách `mangaDexTarget(direction)` từ `navigateWebtoonChapter`. Effect dịch trước chạy khi: chế độ cuộn, truyện MangaDex, mọi trang của chương đã thử dịch, người đọc ở 5 trang cuối, hàng đợi rảnh. Lấy danh sách trang chương sau (/api/fetch-manga) rồi gọi `scanWithGGLens` cho 3 trang đầu với mã ảnh `prefetch_…`. `handleFetchFromUrl` dùng lại danh sách đã lấy nếu cùng chương và còn dưới 10 phút (link MangaDex@Home có hạn).
- Đo local (không Redis, kịch bản `nextch.cjs`, truyện 4 khung): chương đầu có bản dịch sau 6,1 s; bấm "Chương sau" → trang 1 có bản dịch sau 0,6 s và không gọi lại /api/fetch-manga. Mở thẳng chương đó trong trình duyệt mới: 7,8 s (con số này có cả thời gian tải trang). KDT trang 1–4 không đổi (8/2/0/4 ô), không dịch trước khi còn xa cuối chương.
- Chi phí: chỉ dịch trước 3 trang khi người đọc đã tới cuối chương; dùng Google/Gemini như trang thường (tính vào hạn mức `AI_DAILY_LIMIT` nếu bật Gemini).
- tsc 0 lỗi; lint ReaderPage giữ 13 lỗi cũ. Sao lưu: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-13-2026-12-23T10-48-28\`.

## 23/12/2026 – Đợt 14 · Bảng tên riêng theo truyện

- `lib/nameGlossary.ts`: lưu `{ from, to }` theo mã truyện trong localStorage `readora-names-v1` (tối đa 200 dòng/truyện, 60 ký tự/ô), đọc qua `useSeriesNames` (`useSyncExternalStore`, đồng bộ giữa các tab). `applyNames` đổi theo từ trọn vẹn, không phân biệt hoa thường; tên gốc viết hoa thì chỉ đổi chỗ cũng viết hoa ("Tim" không đổi "tim"); tên dài đổi trước. `suggestNames` lấy từ viết hoa chữ đầu (≥ 3 chữ cái Latin, bỏ chữ IN HOA cả từ) có trong cả câu gốc và bản dịch.
- `ReaderPage`: `namedOverlaysByImage` áp bảng tên lên bản dịch trước khi đưa cho `LongStripReader`, nên bố cục chữ tính lại theo tên mới. Chỉ chế độ cuộn (chế độ trang dùng để sửa bản dịch, giữ nguyên).
- `ReaderSettingsPanel`: mục "Tên riêng của truyện này" (danh sách, nút xóa, ô thêm, gợi ý "Gặp trong chương").
- Kiểm tra local (KDT chương 1, `names14.cjs`): đặt "Lunalith → Lunalis" → trang 4 hiện "Nữ thần Lunalis đã đưa ra một lời tiên tri..."; gợi ý ban đầu có "CALMNES", "NODATA" (chữ IN HOA lỗi OCR) nên bỏ từ IN HOA cả từ, còn lại tên thật (Farina, Sheska, Might, Mabel…); bấm xóa → "Lunalith" quay lại ngay.
- tsc 0 lỗi; lint ReaderPage giữ 13 lỗi cũ, ReaderSettingsPanel và nameGlossary 0. Sao lưu: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-14-2026-12-23T11-12-43\`.

## 23/12/2026 – Đợt 15 · SEO

- Rà soát: robots.txt và sitemap.xml còn trỏ `readora.ddns.net`; sitemap chỉ có trang chủ; tiêu đề chung là tiếng Anh; trang truyện là client component nên HTML chỉ có "Đang tải...", không có tiêu đề hay mô tả riêng.
- Sửa: `lib/site.ts`, `lib/categories.ts` (tách danh mục khỏi client component), `lib/mangaSeo.ts` (MangaDex `/manga/{id}`, `next.revalidate` 1 ngày, mô tả tiếng Việt qua `translateDescriptions` chờ tối đa 1,5 s, có `description.vi` thì dùng luôn). `app/manga/[id]/page.tsx` thành phần server (metadata + JSON-LD trong Suspense), giao diện cũ chuyển sang `MangaDetailClient.tsx` nhận `id`. Layout metadata cho /search, /tu-truyen (noindex), /support; metadata cho /about, /sources, /privacy.
- Đo local (`seo15.cjs`): 9 trang đều có tiêu đề tiếng Việt và canonical về readora.click; sitemap 360 URL (300 truyện); robots.txt đúng. Trang truyện: lần đầu chờ MangaDex xong mới gửi HTML (~1–1,9 s); đưa JSON-LD vào Suspense thì byte đầu còn 66–158 ms, phần thẻ đến sau. Tên dài (KDT, 140 ký tự) cắt còn ≤ 60 ký tự cho `<title>`.
- Next 16 "stream" metadata: trình duyệt và Googlebot nhận `<title>` ở cuối HTML (Google chạy JS nên đọc được); Facebook, Twitter, Bing nhận trong `<head>` (đã kiểm tra bằng User-Agent của từng bot).
- Bản thử dich-truyen-nu.vercel.app cũng có canonical trỏ về readora.click, nên Google không coi là nội dung trùng.
- tsc 0 lỗi; lint các file mới 0 lỗi, MangaDexCategoryPage giữ 2 lỗi cũ. Sao lưu: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-15b-…\` (thư mục `readora-15-…` đầu tiên bị lỗi tên, có GHI_CHU.txt).

## 23/12/2026 – Đợt 16 · Chống phá

- Rà soát nhiều vai (cùng ngày): `/api/page-cache` nhận bản dịch tùy ý từ bất kỳ ai, SET NX 90 ngày nên bản giả không ghi đè được; `translate-text`, `fetch-manga`, `fetch-text` không giới hạn lượt; `ocr-log` ghi mọi thứ vào log. `fetch-manga` chỉ mở 6 tên miền, `image-proxy` có danh sách cho phép (ổn).
- `lib/abuseGuard.ts`: `signTranslation`/`verifySignedTexts` (HMAC-SHA256 trên mã trang + ngôn ngữ + câu; so sánh sau khi bỏ khoảng trắng và dấu ngoặc vì trình duyệt tách câu 10F và đổi ngoặc kép), `containsLink`, `rateLimit` (Redis INCR theo cửa sổ cố định, khóa `rl:v1:<nhóm>:<sha1 IP>:<cửa sổ>`; không có Redis thì đếm trong bộ nhớ), `tooManyRequests` (429 + Retry-After).
- Trình duyệt giữ `{ t, s }` từ phản hồi dịch (`prefetchPageTranslations` → `signed`) và gửi kèm khi lưu (`saveCachedPage(..., signed)`).
- Thử tấn công trên bản thử (`attack16.cjs`, trang giả mã băm toàn số 0): ghi chữ không ký → 422 missing-signatures; chữ ký giả → 422 bad-signature; câu thật + "evil.com" → 422 link; sửa một chữ → 422 unsigned-text; câu thật tách 2 khung + đổi ngoặc → lưu được; trang rỗng 1 IP → need-second-vote; 65 yêu cầu dịch liên tiếp → 59 qua (400 vì body sai) + 6 bị 429; ocr-log → 204. Lần thử để lại 1 khóa cache cho trang giả (không ai đọc, hết hạn sau 90 ngày).
- Đọc thật trên bản thử (`legit16.cjs`, webtoon chương 0f01d260): 15 trang dịch xong đều `saved: true`, không có 422/429. Ở máy (không Redis): KDT trang 1–4 vẫn 8/2/0/4 ô; giới hạn bộ nhớ bật sau 60 yêu cầu/phút.
- tsc 0 lỗi; lint các file đổi 0 lỗi mới (useMangaTranslator giữ 3 lỗi cũ). Sao lưu: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-16-2026-12-23T11-52-55\`.

## 23/12/2026 – Đợt 17 · Điện thoại

Đo bằng `lcp.cjs`/`lcp2.cjs` (iPhone 13, 4G giả lập, CPU chậm ×4) trên bản thử.

| Bước | LCP | Ghi chú |
|---|---|---|
| Trước Đợt 17 | 4,4–4,7 s (ấm), 5,5 s (lần đo vai điện thoại) | Phần tử LCP = ảnh nền mờ khung nổi bật (196 KB, bản 512 px), bắt đầu tải ở giây 2,7–3,0 vì phải chờ JS; API trang chủ quá 35 phút không ai gọi thì MISS 3,9 s |
| Tải trước ảnh + ảnh nền 256 px + bộ đệm API 1 ngày | 3,9–4,9 s | Ảnh tải xong ở giây 1,25 (59 KB) nhưng chỉ được vẽ khi React vẽ khung nổi bật |
| ISR + vẽ sẵn ở máy chủ | 3,4–3,5 s | HTML đã có khung nổi bật (người dùng thấy từ giây 1,0), nhưng `useSearchParams` trên trang tĩnh khiến React bỏ HTML và vẽ lại; Chrome tính LCP theo bản vẽ lại |
| Chỉ ô nhỏ `ReaderFlag` đọc tham số, trang chủ hydrate | 2,5–2,9 s | Nút DOM của HTML vẽ sẵn còn nguyên sau hydrate, không lỗi |
| Ẩn ảnh nền mờ dưới 640 px | **1,4–2,8 s** (4 lần: 1,38 / 1,88 / 2,18 / 2,83) | Phần tử LCP = tên truyện nổi bật; dao động do CPU ×4 phải xử lý JS |

- `app/page.tsx`: `revalidate = 300`, `loadHomePrimary()` gọi `/api/mangadex?action=home-primary` của chính web (`VERCEL_PROJECT_PRODUCTION_URL` hoặc `VERCEL_URL`, ở máy là localhost), lỗi/quá 4 s thì vẽ khung chờ như cũ. Script `READER_BOOT_SCRIPT` thêm lớp `readora-reader-boot` cho link trang đọc để ẩn trang chủ vẽ sẵn; trang đọc mở thẳng không nháy trang chủ, chỉ tải thêm 1 ảnh bìa.
- `app/HomeEntry.tsx`: `ReaderFlag` (Suspense riêng) đọc `useSearchParams` rồi báo lên; trang chủ không còn nằm trong vùng bị vẽ lại. `MangaDexHome` nhận `initialPrimary`, đọc bản nhớ mô tả nổi bật sau khi hydrate, `suppressHydrationWarning` cho chữ "x phút trước".
- Thanh đọc nổi: 0 nút nhỏ hơn 32 px trên điện thoại (trước 3). Cỡ chữ mặc định "Lớn" dưới 640 px: trung vị chữ dịch 12,0 → 12,2 px, nhỏ nhất 10,0 → 10,7 px (chữ vẫn bị giới hạn bởi bong bóng nên tăng ít). "Đặt lại mặc định" giờ xóa lựa chọn đã lưu.
- tsc 0 lỗi; lint các file đổi 0 lỗi. Máy chủ dev ở máy phục vụ CSS cũ sau khi sửa globals.css (chưa nạp lại); bản build trên Vercel có quy tắc mới. Sao lưu: `C:\LeDucLuong\_Luu_Tru_Ngoai\readora-17-2026-12-23T12-19-18\`.
