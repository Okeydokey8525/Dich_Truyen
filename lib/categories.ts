// Danh mục /titles/[category]. Tách khỏi MangaDexCategoryPage (client) để trang server và sitemap dùng chung (Đợt 15).
export const CATEGORY_INFO: Record<string, { title: string; description: string }> = {
  latest: { title: 'Chương mới cập nhật', description: 'Những truyện có chương mới được cập nhật gần đây.' },
  recommended: { title: 'Đề xuất', description: 'Những truyện được MangaDex đề xuất theo mức độ phổ biến.' },
  selfpublished: { title: 'Tự xuất bản', description: 'Những truyện tự xuất bản trên MangaDex.' },
  seasonal: { title: 'Truyện theo mùa', description: 'Những truyện đang được cập nhật trong mùa này.' },
  recent: { title: 'Truyện mới thêm', description: 'Những tựa truyện mới được thêm vào thư viện.' },
  'recently-updated': { title: 'Truyện vừa cập nhật', description: 'Những truyện vừa được cập nhật gần đây.' },
  manga: { title: 'Manga', description: 'Truyện tranh gốc Nhật Bản, xếp theo chương mới nhất.' },
  manhwa: { title: 'Manhwa', description: 'Truyện tranh gốc Hàn Quốc, xếp theo chương mới nhất.' },
  manhua: { title: 'Manhua', description: 'Truyện tranh gốc Trung Quốc, xếp theo chương mới nhất.' },
  // Đợt 6B: bảng xếp hạng.
  'top-week': { title: 'Top tuần', description: 'Truyện được theo dõi nhiều nhất trên MangaDex trong số truyện có chương mới 7 ngày qua.' },
  'top-month': { title: 'Top tháng', description: 'Truyện được theo dõi nhiều nhất trên MangaDex trong số truyện có chương mới 30 ngày qua.' },
  'top-rated': { title: 'Đánh giá cao', description: 'Truyện có điểm đánh giá cao nhất trên MangaDex.' },
}
