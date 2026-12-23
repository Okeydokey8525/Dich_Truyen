# Kế hoạch tối ưu Readora

Người làm: Lương (Okeydokey8525) + Thành. Bắt đầu 04/12/2026. Ai muốn đổi kế hoạch thì sửa thẳng file này trong PR.

## Nguyên tắc

- Mỗi đợt một nhánh git → Pull Request → Vercel tạo link xem thử → hai người kiểm tra → Thành merge → web thật cập nhật. Không push thẳng `main`.
- Mỗi đợt đo **trước và sau** bằng cùng cách (PageSpeed + thời gian mở chương 45 Solo Leveling), ghi vào `docs/NHAT_KY.md`.
- Ưu tiên giải pháp **0 đồng**. Chỉ nâng cấp server khi số đo cho thấy cần (đợt 6).
- Commit dưới tên `Okeydokey8525`.

## Số đo gốc (04/12/2026, web thật readora.ddns.net trên Vercel)

| Chỉ số | Giá trị |
|---|---|
| PageSpeed điện thoại / máy tính | 69 / 79 |
| LCP điện thoại | 6,5 s |
| Mở chương 19 trang (`/api/fetch-manga`) | 8,5 s, một gói JSON base64 ~8 MB |
| Mỗi lần gọi `/api/translate-text` | 4–9 s |
| Ảnh trang chủ | ~4,5 MB (ảnh bìa 512px ~125 KB/ảnh; bản 256px ~40 KB) |
| `/api/mangadex?action=home` | 1–4 s, `Cache-Control: no-store` |
| Model ONNX trên web thật | `/models/*.onnx` trả 404 (bị `.vercelignore` loại) → web thật không chạy detector |

## Các đợt

### Đợt 0 – Chuẩn bị chỗ làm việc
- [x] Nhánh `chuan-bi/dot-0-workspace`, khôi phục `components/`, `data/`, `translation-data/` từ git.
- [x] Chép model từ `.open-next/assets/models/` sang `public/models/` (không commit).
- [x] `.gitignore`: bỏ `.open-next/`, `tsconfig.tsbuildinfo`, `public/models/`, `graphify-out/`.
- [x] `docs/` (kế hoạch, nhật ký) và `C:\LeDucLuong\readora-lab\` (thử model AI, ngoài repo).
- [x] `npm install`, chạy `localhost:3000`, mở được trang chủ + chương 45.

### Đợt 1 – Tăng tốc tải (nhánh `toi-uu/dot-1-tai-nhanh`) – xong ở máy, chờ PR
1. [x] Chương MangaDex: trả danh sách link ảnh (qua `/api/image-proxy`) thay vì gói base64, ảnh hiện dần. Lấy danh sách trang và chương trước/sau song song.
2. [x] Cache API MangaDex (trang chủ, chi tiết, tìm kiếm, thể loại) 5 phút trên CDN; khung xương thay "Đang tải...".
3. [x] Ảnh bìa 256px cho thẻ nhỏ (512px cho ảnh lớn/trang chi tiết), khai báo kích thước, tải lười; ảnh chương MangaDex cache 30 ngày ở trình duyệt, 1 năm ở CDN.
4. [x] Trang đọc tách khỏi trang chủ (`next/dynamic`); detector ONNX và Hachimi chỉ nạp khi dùng; trang đầu không còn bị tải 2 lần.
5. [x] **Đổi so với kế hoạch:** không ẩn chương theo ngôn ngữ, mà bỏ chương "link ngoài" (0 trang, không đọc được) và xếp ưu tiên en > vi > ja/ko/zh > còn lại khi một số chương có nhiều bản. Lý do: nhiều truyện (ví dụ Solo Leveling) chỉ có bản tiếng Anh dạng link ngoài, ẩn ngôn ngữ khác thì không còn chương nào đọc được.
6. [x] Tắt Google Analytics khi chạy ở máy.

Mục tiêu: trang đầu chương < 2 s trên máy tính; PageSpeed điện thoại ≥ 85 (đo lại trên link xem thử Vercel).

Còn biết trước: link ảnh MangaDex@Home có token hết hạn (~15 phút) → đọc rất lâu một chương thì các trang sau có thể lỗi; xử lý khi cần (tải lại danh sách trang).

### Đợt 1b – Đọc cuộn dọc (cùng nhánh `toi-uu/dot-1-tai-nhanh`, kéo từ đợt 5 lên theo yêu cầu 05/12)
1. [x] Chế độ "Cuộn dọc" (mặc định): mọi trang nối liền, ảnh tải lười, mỗi trang có lớp chữ dịch riêng.
2. [x] Tách cách tính vị trí/cỡ chữ ra `components/overlayLayout.ts` (dùng chung cho cả hai chế độ; đợt 2 sửa ở đây).
3. [x] Dịch theo chỗ đang đọc: trang đang xem + 2 trang kế, lần lượt từng trang; không dịch dồn cả chương.
4. [x] Nút "Cuộn dọc / Từng trang · sửa bản dịch" + nút "Sửa trang này" ở góc; nhớ lựa chọn trên máy; đổi chế độ giữ đúng trang, không dịch lại trang đã dịch.
5. [x] Cuối chương: "Hết chương X" + Chap trước / Mục lục / Chap sau; ô số trang "x / y".

### Đợt 2A – Tăng tốc dịch chữ trong ảnh (cùng nhánh `toi-uu/dot-1-tai-nhanh`, thêm 05/12) – xong ở máy
1. [x] `/api/translate-text` (dịch ảnh): gọi `google-translate-api-x` trước, Chrome ẩn chỉ là đường dự phòng khi lỗi/429.
2. [x] Các bóng thoại của một trang chạy song song thật (trang đọc vốn gửi 3 request cùng lúc, nhưng server xếp hàng qua một Chrome ẩn).
3. [x] Dùng bộ nhớ dịch trước khi gọi Google; bỏ tra từ điển cho câu dài (trang đọc không dùng kết quả đó).
4. [x] Lỗi ghi file bộ nhớ dịch (Vercel không cho ghi) chỉ báo cảnh báo, không làm hỏng hàng đợi ghi.

Kết quả: trang 3 bóng thoại 7,6–9,2 s → 0,9–1,4 s (câu mới), ~0,1 s (câu đã có trong bộ nhớ). Chưa đo trên Vercel.

### Đợt 2 – Bản dịch đẹp (nhánh `ui/dot-2-hien-thi-ban-dich`)
0. [x] Không phủ ô lên logo/tên truyện, credit, tên web, chữ OCR đọc nhầm: bỏ vùng chỉ có chữ Latin trong chương chữ không Latin; bỏ ô khi Google trả nguyên văn hoặc chỉ phiên âm (`components/translationFilters.ts`). (Thêm 05/12 từ ảnh lỗi Lương gửi.)
1. [x] Lấy màu nền quanh ô chữ thay ô trắng; chữ tự đổi trắng/đen theo nền, có viền; bo góc, mờ viền khung. **(đã duyệt)** (`components/overlayPaint.ts`, dùng cho cả hai chế độ đọc.)
2. [x] Font truyện tranh có dấu tiếng Việt, nhúng vào web: **Patrick Hand** (Lương chọn 11/12, làm ở đợt 5G).
3. [x] Cỡ chữ tối thiểu theo bề rộng trang đang hiển thị (~1,6 %, 10–13 px); chưa vừa thì nới khung (Lương chọn 11/12, đợt 5G).
4. [x] Xóa nét chữ gốc bằng mask + inpainting nhẹ. **(đã duyệt)** Làm bằng xử lý ảnh trên trình duyệt, không cần model (`components/textEraser.ts`): phân loại nền phẳng / chuyển màu / phức tạp trên dải viền quanh chữ, tách nét chữ bằng ngưỡng kép, tô lại bằng màu lan từ nền xung quanh; kết quả là "miếng vá" PNG đặt dưới chữ dịch.
5. [x] Nút "Xem bản gốc / bản dịch". **(đã duyệt)** Nút ở đầu chương (cả hai chế độ) và trong ô nổi "x / y" (cuộn dọc); chỉ ẩn lớp chữ dịch + miếng vá, bản dịch vẫn giữ và vẫn dịch ngầm.

### Đợt 3 – Model riêng (song song, trong `readora-lab`)
Mục tiêu: biết **hình ô thoại** (`bubble`) và **chữ ngoài ô** (`text_free`) để đặt chữ dịch và xóa chữ gọn trong ô; bổ sung cho Google Lens (Lens vẫn đọc chữ). Chạy trên trình duyệt, < 15 MB.
Đổi 06/12: **không dùng Ultralytics YOLO** (giấy phép AGPL-3.0 buộc công khai mã nguồn web). Lương duyệt lộ trình 07/12:
- **M0** [x] Bộ đánh giá 63 trang (manga / manhwa / manhua), bản nháp Lens + detector cũ, trang gán nhãn, script đo (`readora-lab/datasets/eval-m0`, `readora-lab/scripts`). Còn: Lương gán nhãn → số đo nền.
- **M1** Hướng A: xử lý ảnh, không model (tô loang từ khung chữ Lens ra viền ô) — hợp truyện trắng đen.
- **M2** Hướng B + C: RF-DETR-Seg (Apache-2.0) huấn luyện trên Kaggle cho truyện màu, nén int8, chạy bằng transformers.js / onnxruntime-web có sẵn. Dữ liệu: Manga109-s (phải nộp đơn) + bộ ô thoại màu CC BY.
- **M3** Nén model dịch trên trình duyệt (EnViT5, Hachimi đang fp32) xuống q8/q4, đo dung lượng + chất lượng.
- Để sau: OCR riêng (manga-ocr, PP-OCRv5), xóa chữ bằng model (MI-GAN, LaMa).

### Đợt 4 – Cache bản dịch dùng chung
Dịch một lần, người sau dùng lại; gửi cả trang một lần; sửa bộ nhớ dịch đang ghi file (Vercel không giữ file).
Đã chốt 05/12: kho **Upstash Redis Free qua Vercel Marketplace** (500K lệnh/tháng, 250 MB; Supabase bị tạm dừng khi ít truy cập, Cloudflare KV chỉ 1.000 lượt ghi/ngày). Bản dịch người đọc tự sửa chỉ giữ trên máy họ; không cache ảnh người dùng tự tải lên.
- **4A** [x] Bộ nhớ dịch theo câu lên Redis (`lib/sharedStore.ts`, `lib/translationMemory.ts`), file JSON trong repo là bản có sẵn; `/api/translate-text` nhận `texts[]`, trang đọc gửi cả trang một request. Đã chạy trên Vercel cá nhân.
- **4B** [x] Cache cả trang (`/api/page-cache`): vị trí khung chữ + chữ gốc + bản dịch (màu nền tính lại trên máy); người sau bỏ qua Lens và Google Dịch, chỉ chạy lại bước xóa chữ trên máy. Chỉ trang MangaDex/Rawkuma, bản lưu đầu tiên được giữ.
- **4C** [x] Đo lần mở đầu / lần mở sau trên Vercel: trang đầu 7,4 s → 2,6–3,4 s, lần sau 0 lần gọi Lens và Google (chi tiết ở `NHAT_KY.md`).
- Khi merge vào web thật: Thành cần tạo kho Upstash riêng gắn vào project Vercel của Thành (thiếu kho thì web vẫn chạy như cũ).

### Đợt 5 – Giao diện chuyên nghiệp + tính năng người đọc
Quy chuẩn giao diện, thống nhất tiếng Việt, bỏ email đầu trang, thiết kế lại trang chủ/truyện/đọc, chế độ đọc, giao diện điện thoại, lịch sử + theo dõi lưu trên máy người dùng.
Chia 4 phần (Lương duyệt 05/12, làm 5A trước):
- **5A** [x] Việt hóa + sửa lỗi hiển thị: bỏ email đầu trang, tiêu đề mục/thể loại/trạng thái/tên ngôn ngữ bằng tiếng Việt (`lib/viLabels.ts`), mô tả truyện hiện link thay vì ký hiệu markdown (`components/MangaDescription.tsx`), đầu trang trên điện thoại gọn 2 hàng, nút nổi ở trang đọc chỉ hiện khi đã cuộn qua đầu trang.
- **5B** [x] Lịch sử đọc + theo dõi (lưu trên máy): "Đọc tiếp", "Tủ truyện", đánh dấu chương đã đọc, ô tìm chương.
- **5C** Thiết kế lại theo bộ quy chuẩn chung. Lương chọn mẫu C (bố cục kiểu web truyện Việt, tham khảo TruyenQQ, giữ màu tím Readora, nền sáng).
  - **5C-1** [x] Đầu trang mới (trắng + thanh danh mục tím), trang chủ, trang danh mục, Tủ truyện; lọc Manga/Manhwa/Manhua.
  - **5C-2** [x] Chuyển nốt trang truyện, tìm kiếm, giới thiệu, nguồn, ủng hộ, chân trang sang nền sáng; trình đọc giữ nền tối.
- **5D** [x] Tùy chọn đọc: độ rộng trang, khoảng cách, nền, cỡ chữ + font bản dịch (gộp mục 2.2).
- **5H-1** [x] Xếp chữ dịch vào trong bong bóng thoại (chế độ cuộn dọc): tìm vùng cùng màu nền quanh khung chữ, chọn hình cho chữ to nhất. Còn 5H-3 (đo trên 63 trang M0).
- **5I-1** [x] Chỉ dịch lời thoại: bỏ chữ hiệu ứng (tượng thanh Nhật/Hàn/Trung/Anh, chữ to trên hình), chữ vẽ khác hệ chữ của trang, quảng cáo, trang credit, tiêu đề chương, watermark (`components/sfxFilter.ts`). **5I-2** [x] (12/12) đo 3 chương màu: bộ lọc không bỏ nhầm câu thoại nào; lỗi thật là chữ viết thẳng lên tranh màu (lời dẫn ngoài bong bóng) bị xóa thành mảng nhòe và chữ dịch tối trên nền nâu khó đọc → chỉ xóa nét chữ theo màu chữ, chữ dịch trắng viền đen (`textEraser.ts`, `overlayPaint.ts`). Đã sửa thêm (12/12): bong bóng to bị cắt giữa hai ảnh ở Agyeogui Ending ch.64 từng có chữ dịch một dòng dài ở mép trên, bong bóng để trống → nay xếp trong bong bóng (`bubbleFit.ts`, `overlayLayout.ts`).
- **5H-2** [x] Xếp từng dòng theo bề rộng thật của bong bóng ở dòng đó (dòng giữa dài, trên/dưới ngắn); áp cho cả chế độ từng trang.
- **5G** [x] Phông Patrick Hand cho chữ dịch + cỡ chữ tối thiểu theo bề rộng trang, nới khung khi chưa vừa (mục 2.2, 2.3).
- **5F** [x] Ảnh trang lỗi thì tự lấy lại link (nút "Thử lại"), chế độ từng trang mở lại đúng trang, báo rõ chương link ngoài; đo hiệu năng giả lập điện thoại (PageSpeed API hết lượt, xem `NHAT_KY.md` 11/12).
- **5E** [x] Cuộn dọc tự dịch nối tiếp tới hết chương: ưu tiên trang đang đọc + 2 trang kế, xong thì dịch tiếp các trang sau mà không cần cuộn (Lương yêu cầu 06/12; đổi so với đợt 1b "không dịch dồn cả chương").

### Giao diện kiểu web truyện Việt (6A–6E) và dịch theo ngữ cảnh (7A–7C) – kế hoạch 11/12/2026
Số hiệu riêng, khác "Đợt 6 – Máy xử lý" bên dưới. Học từ TruyenQQ (truyenqqko.com) và NetTruyen (hinettruyen.com) mà Lương hay đọc; không học quảng cáo che màn hình và link cá cược.
- **6A** [x] Sáng/tối: nút Sáng → Tối → Theo máy trên thanh đầu trang, lưu `localStorage` `readora-theme`, script trong `<head>` đặt `data-theme` trước khi vẽ (không chớp). Màu theo vai trò trong `app/globals.css` (bg-page, bg-surface, text-ink, text-muted, border-line, bg-accent…), đổi 286 chỗ màu cứng ở thanh đầu trang, trang chủ, danh mục, trang truyện, tìm kiếm, tủ truyện, nguồn, giới thiệu, ủng hộ, quyền riêng tư, chân trang.
- **6B** [x] Thanh đầu trang + trang chủ: menu Thể loại ▾ (42 mục: 22 thể loại, 16 chủ đề, 4 đối tượng) và Xếp hạng ▾ (6 bảng), Lịch sử / Theo dõi, cột Top tuần/tháng/mọi lúc (MangaDex `followedCount` + `/statistics/manga`), ô truyện hiện 3 chương mới, trang `/the-loai/[slug]`.
- **6C** [x] Tìm nâng cao (thể loại có/loại trừ, tình trạng, nước, sắp xếp, phân trang, bộ lọc nằm trên URL); trang truyện thêm thẻ thể loại bấm được, số người theo dõi và điểm.
- **6D** [x] Trang đọc: phím ← → chuyển chương, nút báo lỗi chương (lưu vào Redis `rp:v1`) ở thanh trên và cuối chương (ô chọn chương và thanh dưới đáy đã có).
- **6E** [x] Trang đọc/trang sửa theo nút Sáng/Tối (nền đọc mặc định "Theo giao diện"), cột phải trang chủ thêm "Truyện mới lên MangaDex" + "Thể loại nổi bật", mục Đề xuất chấm điểm theo gu từ tủ truyện (`action=recommend`).
- **7A** [x] Dịch gộp cả trang (dạng hội thoại "- câu"), đổi chữ IN HOA thành chữ thường kiểu câu trước khi dịch, lệch số dòng thì dịch từng câu; bộ nhớ trang `tp:v1`, cache trang lên `pc:v2` (`lib/contextTranslate.ts`).
- **7B** [x] Tên riêng: từ Latin Google để nguyên → viết hoa lại, nhớ theo bộ truyện (Redis `nm:v1:<mã truyện>`), lần sau giữ viết hoa ngay từ câu gốc. Chỉ cho nguồn chữ Latin in hoa (bản tiếng Anh).
- **7C** [x] (tùy chọn, chưa chạy thật) Gemini Flash-Lite gói miễn phí dịch cả trang khi có `GEMINI_API_KEY`; giới hạn `AI_DAILY_LIMIT` (mặc định 400/ngày) và 12/phút, lỗi/hết lượt/sai số dòng thì dùng Google (`lib/aiTranslate.ts`).

### Đợt 8 – Bản dịch giống bản gốc – kế hoạch 12/12/2026
Từ ảnh Lương chụp: chữ đè nhau, dịch cả tiêu đề/chữ hiệu ứng, mảng mờ hình chữ nhật trên tranh, chữ dọc/trang bìa, chữ dịch mảnh hơn chữ gốc. Làm theo thứ tự 8A → 8B → 8C → 8D.
- **8A** [x] Gộp các dòng Lens trong cùng bong bóng: ngưỡng khoảng cách dòng trong `groupLensSegmentsStrict` theo cỡ chữ (1,1 × dòng thấp hơn, tối đa 3 % bề rộng trang) thay cho 28 px cố định. Truyện 4 khung ch.24: 41 → 18 đoạn gửi dịch, 6 → 0 cặp ô đè nhau.
- **8B** [x] Xóa chữ không để mảng mờ: nền tranh không tách được màu chữ thì tách nét theo độ sáng (Otsu, chỉ các mảng nằm trọn trong vùng dòng chữ Lens), không tô cả khung nữa. Truyện yêu tinh ch.1: 50/51 khung chữ trên tranh trước bị tô cả khung → nay 0; Yāo Shén Jì ch.1: 49 khung, giữ được viền khung dẫn truyện.
- **8C** [x] Không dịch chữ không phải thoại: dòng hướng dẫn đọc ("READ RIGHT TO LEFT"), dòng bản quyền, tiếng cười/thán từ ngoài bong bóng ("HEH HEH", "YEH", "HMM"; có dấu hỏi thì giữ), tên truyện/tên chương chữ to ở 15 % trên cùng trang, chữ Latin đè trên hình ở trang bìa (trang có tên truyện chữ Nhật/Hàn/Trung rất to). Truyện 4 khung ch.24: 10 → 7 ô dịch, giữ nguyên tiêu đề và chữ hiệu ứng; truyện yêu tinh ch.1: bỏ câu giới thiệu xoay dọc ở 2 trang bìa. Chữ chú thích trên tranh ("[Nắm đấm xoắn ốc]") vẫn dịch.
- **8D** [x] Cỡ và độ đậm chữ dịch theo chữ gốc: đo cạnh ngắn dòng Lens (cỡ chữ) và độ dày nét / chiều cao dòng trên ảnh (`components/sourceTextStyle.ts`); chữ dịch lấy cỡ = 1,2 × dòng gốc (bỏ trần 22 px, tối đa 8 % bề rộng trang), nét được tô dày thêm theo độ đậm chữ gốc (tối đa 0,06 em). Tiếng hét to ("Mất trí nhớ!?", "Là tôi!!") giờ to như bản gốc; truyện 4 khung chữ đậm ra chữ đậm. Chưa đổi sang phông khác (vẫn Patrick Hand).
- **8E** [x] Chữ dịch lấp chỗ trống trong bong bóng (Lương góp ý sau 8D: chữ nhỏ, dư nhiều khoảng trống): trần cỡ chữ trong bong bóng = 1,5 × cỡ chữ gốc (tối đa 8 % bề rộng trang), chọn cỡ lớn nhất để khối chữ chiếm ≤ 88 % chiều cao bong bóng; khối chữ không nới quá khung chữ gốc 35 % mỗi phía (tránh lấn sang bong bóng vẽ chồng). Truyện 4 khung: cỡ trung vị 19 → 24 px.

### Đợt 9 – Sửa lỗi giao diện web thật + học theo TruyenQQ/NetTruyen – 12/12/2026
Kế hoạch chi tiết và bảng so sánh: `docs/KE_HOACH_GIAO_DIEN_9.md` (chờ Lương duyệt 9B–9E).
- **9A** [x] (ở máy, chưa đẩy) Sửa lỗi web thật: Vercel dùng lại cache Turbopack của `next build` → CSS Tailwind cũ (menu/đầu trang trong suốt, nút Sáng vô tác dụng); tắt `turbopackFileSystemCacheForBuild`. Bấm ra ngoài menu chỉ đóng menu. Làm lại `/support`. Trang chủ: HTML tĩnh có sẵn đầu trang + khung chờ, gọi API trang chủ sớm (preload), nhớ dữ liệu 30 phút.
- **9B** [ ] Trang đọc: thanh dính đáy + bảng chọn chương (đề xuất làm trước).
- **9C** [ ] Trang chi tiết: Đọc tiếp chương X, tìm chương, chương đã đọc đổi màu.
- **9D** [ ] Chip lọc nhanh ở trang thể loại/xếp hạng, tooltip thẻ truyện, nhãn Mới/Hot, truyện ngẫu nhiên.
- **9E** [ ] Trạng thái trống, loại lỗi riêng trong Báo lỗi, lối tắt Con trai/Con gái, menu ☰ điện thoại (tùy).

### Đợt 10 – Chất lượng bản dịch trên ảnh
Xem [kế hoạch và tiêu chí đo](KE_HOACH_DOT_10.md).
- **10A** [x] Hoàn thành và kiểm tra local. Bỏ qua trang ghi công và trang tái bản đủ dấu hiệu, giữ nguyên tên chiêu đã xác nhận. Cache trang sang `pc:v4`. Trang ghi công KDT Scans từ 13 đoạn gửi dịch xuống 0, trang thoại cùng chương vẫn có 8 ô.
- **10B** [x] Xóa theo mặt nạ nét chữ và bỏ tô cả ô. Đo local trên ảnh 4 và 9: giữ mép tóc và viền kiểm tra, không còn vệt chữ tối ở mép trái trong mẫu đo.
- **10C** [x] Đo và xếp từng dòng trong vùng an toàn của bong bóng. Chặn tràn ở bong bóng răng cưa, hỗ trợ quầng trắng mờ và thu chữ trong khung OCR khi chưa đủ căn cứ đo được mép. Đã kiểm tra local trên ảnh 2, 5 và 6.
- **10D** [x] Gộp các dòng có cùng vùng trong bong bóng. Đã kiểm tra ảnh 3 và dùng vai người nói và người nghe theo từng bong bóng, đồng thời chỉnh khoảng trắng trong dấu ngoặc kép. Cache dùng `pc:v6` và `tp:v3`.
- **10E** [x] Sửa lùi sau khi đo 10 trên bản thử: bubbleFit tìm lại được bong bóng chữ đậm (4-koma 9/11 ô, trước 3/11), cỡ chữ có sàn ~9 px và chọn hình bong bóng hoặc khung chữ nhật cho chữ to hơn (4-koma trung vị 16,3 → 19,6 px), xóa chữ trong bong bóng theo màu bong bóng, bỏ ghi chú TL/N và dòng tên truyện (kể cả tên nhóm dịch tự dịch lại). Không đổi khóa cache.
- **10F** [x] Khung kể chuyện bậc thang (hai khung chữ nhật chồng nhau, mỗi khung một khối chữ lệch cột): vẫn dịch nguyên câu, rồi cắt bản dịch theo tỉ lệ chữ gốc và đặt mỗi phần vào đúng khối của nó. Trang 4 KDT hết tràn chữ, cỡ chữ 21,5 → 24–26 px. Cache trang lên `pc:v7` (bản dịch `tp:v3` giữ nguyên nên không tốn thêm lượt dịch).

### Đợt 11 – Trang chủ và xếp hạng
- **11A** [x] Mô tả truyện nổi bật bằng tiếng Việt: `action=hero-extra` tự lấy mô tả từ MangaDex, bỏ link/markdown, cắt ~300 ký tự, dịch Google, giữ Redis 30 ngày (`md:vi:v1:<id>:<sha1>`), CDN 1 giờ. Trình duyệt nhớ 24 giờ.
- **11B** [x] Khung nổi bật: thêm cột phải (điểm, theo dõi, tình trạng, nút Đọc ngay / Theo dõi) từ màn hình ≥ 1024 px; bỏ hàng 10 thẻ trùng vốn bị CSS ẩn (trang chủ từ 40 xuống 30 thẻ).
- **11C** [x] "Đang thịnh hành" theo mức tăng theo dõi: ảnh chụp số theo dõi mỗi ngày (`fl:v1:<ngày>`), điểm = theo dõi tăng mỗi ngày ÷ √(tuổi truyện theo ngày + 2), kết quả giữ 1 giờ (`tr:v1:list`). Cần Redis và ảnh chụp cũ ≥ 20 giờ; trước đó dùng cách xếp cũ.
- **11D** [x] Không cần sửa: MangaDex đã xếp "đánh giá" theo điểm Bayes và web hiển thị điểm Bayes (đã đối chiếu 15 truyện đầu bảng).
- **11E** [x] Trang Giới thiệu: "Redora" → "Readora" (6 chỗ).

### Đợt 12 – Việc nhỏ sau Đợt 11
- **12A** [x] Trang chi tiết truyện: mô tả tiếng Việt (`action=vi-description`, ~1500 ký tự, giữ đoạn, Redis 30 ngày, CDN 1 ngày), nút Tiếng Việt / Bản gốc.
- **12B** [x] Câu tách khung (10F) dùng chung cỡ chữ: `splitGroup` trên overlay và trong cache trang; `computeOverlayStyles` lấy cỡ nhỏ nhất của nhóm. Cache trang lên `pc:v8`.
- **12C** [x] Trang bìa chương ("CHAPTER N" + dòng tác giả/họa sĩ): chữ Latin trên tranh giữ nguyên, lời thoại trong bong bóng vẫn dịch.
- **12D** [x] Tìm bằng tiếng Việt có dấu: dịch từ khóa sang tiếng Anh (Redis 90 ngày), bỏ từ nối, tìm theo bản dịch; kết quả khớp từ gốc chỉ giữ khi tên chứa đủ từ khóa.
- Kế tiếp: chờ Thành gộp và triển khai readora.click; sau đó gửi sitemap lên Google Search Console.

### Đợt 17 – Điện thoại
- [x] Trang chủ: ISR 5 phút, máy chủ vẽ sẵn khung nổi bật + lưới truyện (lấy từ chính API trang chủ), React hydrate thay vì vẽ lại; API trang chủ cho CDN trả bản cũ tới 1 ngày; ảnh nền mờ chỉ từ 640 px (bản 256 px); tải trước ảnh bìa nổi bật. LCP điện thoại (iPhone 13, 4G, CPU ×4) 4,4–5,5 s → 1,4–2,8 s.
- [x] Thể loại tiếng Việt ở khung nổi bật; nút thanh đọc cao 40 px trên điện thoại; cỡ chữ dịch mặc định "Lớn" dưới 640 px.
- Kế tiếp: ghi công nhóm dịch ở danh sách chương và trang đọc; kiểm thử tự động cho các hàm thuần; danh sách bỏ qua cho `eslint .`.

### Đợt 16 – Chống phá
- [x] Chữ ký bản dịch: `/api/translate-text` ký từng câu theo trang (HMAC, khóa `READORA_SIGNING_SECRET` hoặc token Redis); `/api/page-cache` chỉ lưu khi mọi ô dịch là một phần của câu có chữ ký, không chứa link; trang rỗng cần 2 IP khác nhau cùng báo.
- [x] Giới hạn lượt theo IP (Redis, không có thì bộ nhớ): dịch 60/phút, lưu cache 60/phút, lấy chương 30/phút, fetch-text 10/phút, Gemini 100 trang/IP/ngày.
- [x] `/api/ocr-log` không ghi gì trên web thật.
- Còn lại: kẻ phá vẫn có thể nhờ máy chủ dịch một câu tự chọn cho một trang rồi lưu (bị giới hạn lượt, không chèn được link). Muốn chặn hẳn cần nút báo cáo + công cụ xóa trang cache.
- Kế tiếp: Đợt 17 tăng tốc điện thoại (LCP trang chủ 5,5 s, thể loại tiếng Anh ở khung nổi bật, nút nhỏ, cỡ chữ mặc định), ghi công nhóm dịch, kiểm thử tự động.

### Đợt 15 – SEO
- [x] Tên miền chính `lib/site.ts` (`NEXT_PUBLIC_SITE_URL`, mặc định https://www.readora.click); robots.txt và sitemap.xml trước đây còn trỏ về readora.ddns.net.
- [x] Tiêu đề/mô tả tiếng Việt, mẫu "… | Readora", Open Graph mặc định, canonical cho trang chủ (gồm cả trang đọc ?reader=1), thể loại, danh mục, tìm kiếm.
- [x] Trang truyện /manga/[id]: phần server mới lấy tên, mô tả tiếng Việt, ảnh bìa từ MangaDex (lưu 1 ngày) cho `<title>`, `<meta>`, Open Graph và JSON-LD `ComicSeries`; truyện 18+ gắn noindex.
- [x] sitemap.xml: 60 trang tĩnh/danh mục/thể loại + 300 truyện theo dõi nhiều nhất (bỏ 18+), làm mới mỗi ngày.
- [x] robots.txt chặn /api/ (trừ ảnh bìa), trang đọc `/*reader=1` (bot chạy JS sẽ tốn lượt OCR + dịch) và /tu-truyen.

### Đợt 14 – Bảng tên riêng theo truyện
- [x] Tùy chọn đọc → "Tên riêng của truyện này": cặp "chữ trong bản dịch → đổi thành", lưu trên máy người đọc (localStorage `readora-names-v1`, theo mã truyện), áp khi hiển thị ở chế độ cuộn. Gợi ý tên gặp trong chương (từ viết hoa có trong cả câu gốc và bản dịch). Không ghi lên máy chủ, không đổi cache trang.
- Để sau: bảng tên chung cho mọi người (cần kiểm duyệt, chống phá) và gửi tên cho Gemini làm gợi ý.

### Đợt 13 – Dịch trước chương kế tiếp
- [x] Chế độ cuộn, truyện MangaDex: khi cả chương đã dịch và người đọc tới 5 trang cuối, lấy sẵn danh sách trang chương sau và dịch trước 3 trang đầu (từng trang, chỉ khi hàng đợi rảnh). Bộ nhớ trang trên trình duyệt (300 trang) giữ kết quả, bấm "Chương sau" dùng lại danh sách trang lấy sẵn (< 10 phút). Đo local: trang 1 chương sau có bản dịch sau 0,6 s (mở thẳng không dịch trước: 7,8 s).

### Đợt 6 – Máy xử lý việc nặng (chỉ khi số đo cho thấy cần)
Oracle Always Free hoặc VPS, hàng đợi cho Chrome ẩn / OCR / model; Vercel vẫn lo phần web.
Không dùng Codespaces hay nhiều tài khoản Vercel free làm server (hết quota nhanh, dễ vi phạm điều khoản).

## Phân việc

| Ai | Việc |
|---|---|
| Claude | Code, đo đạc, PR, cập nhật `docs/` |
| Lương | Duyệt từng đợt, chọn font, chạy Kaggle đợt 3, kiểm tra link xem thử |
| Thành | Duyệt và merge PR (tài nguyên khác nhóm tự lo, xem `docs/NHAT_KY.md`) |
