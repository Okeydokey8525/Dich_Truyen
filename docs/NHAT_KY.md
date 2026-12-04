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
