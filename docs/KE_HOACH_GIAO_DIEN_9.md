# Kế hoạch giao diện Đợt 9 – học theo TruyenQQ và NetTruyen (12/12/2026)

Mục tiêu: Readora dùng quen tay như các web truyện Việt (TruyenQQ, NetTruyen) về **tính năng và bố cục**, không chép quảng cáo, không chép hình ảnh/thương hiệu. Tài liệu này để Lương duyệt; **chưa làm gì ở 9B–9E** cho tới khi được đồng ý.

Nguồn: hai bản khảo sát (đọc trang, không đăng nhập, không bấm quảng cáo) ngày 12/12/2026, lưu ngoài repo trong thư mục ghi chú phiên (`research/truyenqq/BAO_CAO_TRUYENQQ.md`, `research/nettruyen/BAO_CAO_NETTRUYEN.md`, kèm ảnh chụp).

## 1. Hai trang tham khảo có gì (tóm tắt)

| Khu vực | TruyenQQ | NetTruyen | Readora hiện tại |
|---|---|---|---|
| Đầu trang | Bóng đèn sáng/tối, tìm kiếm, Thể loại ▾ (47), Xếp hạng ▾ (ngày/tuần/tháng, yêu thích, full, ngẫu nhiên) | Như TruyenQQ, Thể loại ~58 mục, Xếp hạng 10 mục | Có Thể loại ▾, Xếp hạng ▾, Sáng/Tối/Theo máy (hơn) |
| Điện thoại | Nút ☰, 4 ô lối tắt to ở trang chủ | ☰ mở menu toàn màn hình, thể loại dạng xổ | 4 ô lối tắt, thanh danh mục cuộn ngang |
| Thẻ truyện | Nhãn thời gian, New/Hot, nút theo dõi trên bìa, tooltip tóm tắt khi rê chuột | 3 chương mới, số xem/bình luận/theo dõi, tooltip | 3 chương mới, nút theo dõi trên bìa, nhãn ngôn ngữ; **chưa có tooltip, New/Hot** |
| Trang thể loại / xếp hạng | Chip lọc nhanh: tình trạng, quốc gia, sắp xếp | Tab tình trạng + 10 nút sắp xếp | Chỉ 2 nút sắp xếp; lọc phải sang `/search` |
| Tìm nâng cao | Ô tích 3 trạng thái (có/loại/trống), số chương tối thiểu | Không có (404) | Có bao gồm/loại trừ, tình trạng, nước, sắp xếp (ngang TruyenQQ) |
| Chi tiết truyện | Tên khác, tác giả, nhóm dịch, độ tuổi, Đọc từ đầu, danh sách chương có ngày | Chấm sao, theo dõi, Đọc từ đầu / Đọc mới nhất, 20 chương + "Xem thêm", chương đã đọc đổi màu | Đọc chương mới nhất / đầu tiên, theo dõi, rating MangaDex; **chưa có "Đọc tiếp chương X", tìm chương, tên khác** |
| Trang đọc | **Thanh dính đáy**: Trang chủ · ‹ · "Chương N" (bật danh sách chương) · › · Theo dõi; Báo lỗi; phím ←/→ | Như vậy + dropdown chọn chương, huy hiệu lịch sử, Báo lỗi 6 loại | Nút ‹ Chương trước · Mục lục · Chương sau › ở đầu và cuối chương, phím ←/→, Báo lỗi, cài đặt đọc (hơn); **chưa có thanh dính đáy khi đang cuộn giữa chương, chưa chọn chương nhanh** |
| Lịch sử / Theo dõi | Phải đăng nhập | Theo thiết bị, trạng thái trống có hướng dẫn | Theo thiết bị, không cần tài khoản (hơn) |
| Bình luận, tài khoản | Có (nhiều spam) | Có (nhiều spam) | Không – giữ nguyên |
| Quảng cáo | Rất dày, có chuyển hướng | Rất dày | Không – lợi thế, giữ nguyên |

Điểm Readora đã hơn, nên giữ: không quảng cáo/chuyển hướng, tự thử lại ảnh lỗi, cài đặt đọc, tìm kiếm loại trừ thể loại, chế độ "Theo máy", tủ truyện không cần tài khoản, dịch máy.

## 2. Đề xuất theo đợt

| Đợt | Nội dung | Tệp chính | Công sức | Giá trị |
|---|---|---|---|---|
| **9A** (đã làm, chờ duyệt) | Sửa lỗi web thật: CSS cũ trên Vercel (menu/đầu trang trong suốt, nút Sáng vô tác dụng), bấm ra ngoài menu không mở nhầm truyện, làm lại `/support`, trang chủ hiện khung ngay + gọi API sớm + nhớ dữ liệu 30 phút | `next.config.ts`, `app/page.tsx`, `app/HomeEntry.tsx`, `MangaDexHome.tsx`, `ReadoraHeaderWithSources.tsx`, `app/support/page.tsx` | – | Rất cao |
| **9B** | Trang đọc: **thanh điều hướng dính đáy** (Trang chủ · ‹ · "Chương N" · › · Theo dõi · Cài đặt), tự ẩn khi cuộn xuống, hiện khi cuộn lên / chạm; **bảng chọn chương** có ô tìm số chương, chương đã đọc mờ đi; nút Chương trước/sau ở cuối chương | `ReaderPage.tsx`, `LongStripReader.tsx`, component mới `ChapterNavBar.tsx`, `ChapterPicker.tsx` | 1,5–2 ngày | Rất cao (đang ở giữa chương dài phải cuộn hết lên đầu hoặc xuống cuối mới đổi được chương) |
| **9C** | Trang chi tiết: nút **Đọc tiếp (chương X)** từ `useLibrary()`, Đọc từ đầu / Mới nhất; danh sách chương: chương đã đọc đổi màu, 20 chương + "Xem thêm", **ô tìm chương**, ngày từng chương; thêm tên khác, độ tuổi (`contentRating`), nhóm dịch | `app/manga/[id]/page.tsx`, `/api/mangadex?action=detail` | 1 ngày | Cao |
| **9D** | Trang thể loại / xếp hạng: **chip lọc nhanh** (tình trạng, nước, sắp xếp) dùng lại tham số của `/search`; thẻ truyện: **tooltip tóm tắt** khi rê chuột (desktop), nhãn **Mới** (tạo < 7 ngày) / **Hot** (trong top tuần); mục **Truyện ngẫu nhiên** trong Xếp hạng | `MangaDexCategoryPage.tsx`, `MangaDexHome.tsx` (`MangaTile`), `lib/genres.ts`, `/api/mangadex` | 1–1,5 ngày | Trung bình–cao |
| **9E** | Nhỏ: trạng thái trống có hướng dẫn ở Tủ truyện; dialog Báo lỗi thêm loại riêng của Readora (Bản dịch sai · Chữ gốc chưa xóa · Bỏ sót bong bóng · Ảnh lỗi) để thu dữ liệu cải thiện OCR/dịch; lối tắt Con trai / Con gái (shounen/shoujo) trong menu; điện thoại: menu ☰ toàn màn hình thay cho thanh cuộn ngang (tùy, xem sau 9B) | `app/tu-truyen`, `ReportChapterDialog.tsx`, `/api/report`, `ReadoraHeaderWithSources.tsx` | 0,5–1 ngày | Trung bình |
| Để sau | Top ngày, lượt xem (MangaDex không có số liệu xem theo ngày), chấm sao/bình luận/tài khoản (cần máy chủ + kiểm duyệt), đổi server ảnh bằng tay (Readora đã tự thử lại), trang tác giả/nhóm dịch | – | – | Thấp so với công |

Mỗi đợt: một nhánh → PR → bản xem trước Vercel → Thành gộp; đo và chụp ảnh desktop + 375 px, sáng + tối trước khi báo xong. Đợt 9B đụng `ReaderPage.tsx`: không đụng `useMangaTranslator.ts` / `overlayLayout.ts` (phiên Đợt 8E đang sửa).

## 3. Đề xuất

**Làm 9B trước** (thanh dính đáy + bảng chọn chương trong trang đọc). Cả hai trang tham khảo đều đặt nó ở vị trí số 1, và đây là chỗ Readora thiếu rõ nhất: trên điện thoại nút đổi chương chỉ có ở đầu và cuối chương, đang đọc giữa chương dài thì phải cuộn hết; muốn nhảy tới chương bất kỳ phải quay lại Mục lục. Sau đó 9C → 9D → 9E.

## 4. Cần Lương quyết

1. Đồng ý thứ tự 9B → 9C → 9D → 9E, hay muốn đổi?
2. 9E: có muốn menu ☰ toàn màn hình trên điện thoại (giống NetTruyen) thay cho thanh danh mục cuộn ngang không?
