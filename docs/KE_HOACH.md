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

### Đợt 1 – Tăng tốc tải (nhánh `toi-uu/dot-1-tai-nhanh`)
1. Chương MangaDex: trả danh sách link ảnh thay vì gói base64, ảnh hiện dần.
2. Cache dữ liệu trang chủ 5–10 phút; khung xương thay "Đang tải...".
3. Ảnh bìa 256px cho thẻ nhỏ, khai báo kích thước, tải lười, cache ảnh 30 ngày.
4. Chỉ tải thư viện AI (onnx, tesseract, transformers) khi bấm dịch.
5. Lọc chương theo ngôn ngữ (vi/en/ja/ko/zh).
6. Tắt Google Analytics khi chạy ở máy (đang gửi dữ liệu dev lên GA của web thật).

Mục tiêu: trang đầu chương < 2 s trên máy tính; PageSpeed điện thoại ≥ 85.

### Đợt 2 – Bản dịch đẹp (nhánh `ui/dot-2-hien-thi-ban-dich`)
1. Lấy màu nền quanh ô chữ thay ô trắng; chữ tự đổi trắng/đen theo nền, có viền; bo góc, mờ viền khung. **(đã duyệt)**
2. Font truyện tranh có dấu tiếng Việt, nhúng vào web. **Lương chọn từ bảng xem thử.**
3. Cỡ chữ tối thiểu: **chưa chốt**. Hướng nghiên cứu: cỡ chữ tính theo kích thước ô và độ phân giải ảnh, không dùng một con số cố định; ô quá nhỏ thì cho nới khung.
4. Xóa nét chữ gốc bằng mask + inpainting nhẹ. **(đã duyệt)** Lưu ý: model 90 MB hiện không có trên web thật → cần model nhỏ ở đợt 3 hoặc cách khác.
5. Nút "Xem bản gốc / bản dịch". **(đã duyệt)**

### Đợt 3 – Model riêng (song song, trong `readora-lab`)
YOLO-seg 2 lớp `bubble`, `text_free`; huấn luyện Kaggle; xuất ONNX < 15 MB; so với comic-text-detector bằng số đo, thắng mới thay.

### Đợt 4 – Cache bản dịch dùng chung
Dịch một lần, người sau dùng lại; gửi cả trang một lần; chọn kho free (Upstash / Supabase / R2); sửa bộ nhớ dịch đang ghi file (Vercel không giữ file).

### Đợt 5 – Giao diện chuyên nghiệp + tính năng người đọc
Quy chuẩn giao diện, thống nhất tiếng Việt, bỏ email đầu trang, thiết kế lại trang chủ/truyện/đọc, chế độ đọc, giao diện điện thoại, lịch sử + theo dõi lưu trên máy người dùng.

### Đợt 6 – Máy xử lý việc nặng (chỉ khi số đo cho thấy cần)
Oracle Always Free hoặc VPS, hàng đợi cho Chrome ẩn / OCR / model; Vercel vẫn lo phần web.
Không dùng Codespaces hay nhiều tài khoản Vercel free làm server (hết quota nhanh, dễ vi phạm điều khoản).

## Phân việc

| Ai | Việc |
|---|---|
| Claude | Code, đo đạc, PR, cập nhật `docs/` |
| Lương | Duyệt từng đợt, chọn font, chạy Kaggle đợt 3, kiểm tra link xem thử |
| Thành | Duyệt và merge PR (tài nguyên khác nhóm tự lo, xem `docs/NHAT_KY.md`) |
