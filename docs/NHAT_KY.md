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
