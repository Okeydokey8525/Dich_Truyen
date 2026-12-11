// Đợt 6B: thể loại cho menu "Thể loại ▾" và trang /the-loai/[slug].
// id là mã thẻ (tag) cố định của MangaDex (lấy từ https://api.mangadex.org/manga/tag ngày 11/12/2026).
// Bỏ các thẻ nhạy cảm (gore, sexual violence, incest, loli, shota) khỏi menu.
// demographic: lọc theo publicationDemographic của MangaDex thay vì thẻ (giống "Con trai / Con gái" của NetTruyen).

export type Genre = {
  slug: string
  name: string
  group: 'the-loai' | 'chu-de' | 'doi-tuong'
  tagId?: string
  demographic?: 'shounen' | 'shoujo' | 'seinen' | 'josei'
}

export const GENRES: Genre[] = [
  { slug: 'hanh-dong', name: 'Hành động', group: 'the-loai', tagId: '391b0423-d847-456f-aff0-8b0cfc03066b' },
  { slug: 'phieu-luu', name: 'Phiêu lưu', group: 'the-loai', tagId: '87cc87cd-a395-47af-b27a-93258283bbc6' },
  { slug: 'ky-ao', name: 'Kỳ ảo', group: 'the-loai', tagId: 'cdc58593-87dd-415e-bbc0-2ec27bf404cc' },
  { slug: 'hai-huoc', name: 'Hài hước', group: 'the-loai', tagId: '4d32cc48-9f00-4cca-9b5a-a839f0764984' },
  { slug: 'lang-man', name: 'Lãng mạn', group: 'the-loai', tagId: '423e2eae-a7a2-4a8b-ac03-a8351462d71d' },
  { slug: 'chinh-kich', name: 'Chính kịch', group: 'the-loai', tagId: 'b9af3a63-f058-46de-a9a0-e0c13906197a' },
  { slug: 'isekai', name: 'Isekai (dị giới)', group: 'the-loai', tagId: 'ace04997-f6bd-436e-b261-779182193d3d' },
  { slug: 'doi-thuong', name: 'Đời thường', group: 'the-loai', tagId: 'e5301a23-ebd9-49dd-a0cb-2add944c7fe9' },
  { slug: 'bi-an', name: 'Bí ẩn', group: 'the-loai', tagId: 'ee968100-4191-4968-93d3-f82d72be7e46' },
  { slug: 'tam-ly', name: 'Tâm lý', group: 'the-loai', tagId: '3b60b75c-a2d7-4860-ab56-05f391bb889c' },
  { slug: 'kinh-di', name: 'Kinh dị', group: 'the-loai', tagId: 'cdad7e68-1419-41dd-bdce-27753074a640' },
  { slug: 'giat-gan', name: 'Giật gân', group: 'the-loai', tagId: '07251805-a27e-4d59-b488-f0bfbec15168' },
  { slug: 'khoa-hoc-vien-tuong', name: 'Khoa học viễn tưởng', group: 'the-loai', tagId: '256c8bd9-4904-4360-bf4f-508a76d67183' },
  { slug: 'lich-su', name: 'Lịch sử', group: 'the-loai', tagId: '33771934-028e-4cb3-8744-691e866a923e' },
  { slug: 'vo-hiep', name: 'Võ hiệp', group: 'the-loai', tagId: 'acc803a4-c95a-4c22-86fc-eb6b582d82a2' },
  { slug: 'the-thao', name: 'Thể thao', group: 'the-loai', tagId: '69964a64-2f90-4d33-beeb-f3ed2875eb4c' },
  { slug: 'bi-kich', name: 'Bi kịch', group: 'the-loai', tagId: 'f8f62932-27da-4fe4-8ee1-6779a8c5edba' },
  { slug: 'toi-pham', name: 'Tội phạm', group: 'the-loai', tagId: '5ca48985-9a9d-4bd8-be29-80dc0303db72' },
  { slug: 'sieu-anh-hung', name: 'Siêu anh hùng', group: 'the-loai', tagId: '7064a261-a137-4d3a-8848-2d385de3a99c' },
  { slug: 'robot', name: 'Robot (Mecha)', group: 'the-loai', tagId: '50880a9d-5440-4732-9afb-8f457127e836' },
  { slug: 'dam-my', name: 'Đam mỹ (BL)', group: 'the-loai', tagId: '5920b825-4181-4a17-beeb-9918b0ff7a30' },
  { slug: 'bach-hop', name: 'Bách hợp (GL)', group: 'the-loai', tagId: 'a3c67850-4684-404e-9b7f-c69850ee5da6' },
  { slug: 'chuyen-sinh', name: 'Chuyển sinh', group: 'chu-de', tagId: '0bc90acb-ccc1-44ca-a34a-b9f3a73259d0' },
  { slug: 'vo-thuat', name: 'Võ thuật', group: 'chu-de', tagId: '799c202e-7daa-44eb-9cf7-8a3c0441531e' },
  { slug: 'phep-thuat', name: 'Phép thuật', group: 'chu-de', tagId: 'a1f53773-c69a-4ce5-8cab-fffcd90b1565' },
  { slug: 'sieu-nhien', name: 'Siêu nhiên', group: 'chu-de', tagId: 'eabc5b4c-6aff-42f3-b657-3e90cbd00b75' },
  { slug: 'hoc-duong', name: 'Học đường', group: 'chu-de', tagId: 'caaa44eb-cd40-4177-b930-79d3ef2afe87' },
  { slug: 'harem', name: 'Harem', group: 'chu-de', tagId: 'aafb99c1-7f60-43fa-b75f-fc9502ce29c7' },
  { slug: 'quai-vat', name: 'Quái vật', group: 'chu-de', tagId: '36fd93ea-e8b8-445e-b836-358f02b3d33d' },
  { slug: 'sinh-ton', name: 'Sinh tồn', group: 'chu-de', tagId: '5fff9cde-849c-4d78-aab0-0d52b2ee1d25' },
  { slug: 'hau-tan-the', name: 'Hậu tận thế', group: 'chu-de', tagId: '9467335a-1b83-4497-9231-765337a00b96' },
  { slug: 'du-hanh-thoi-gian', name: 'Du hành thời gian', group: 'chu-de', tagId: '292e862b-2d17-4062-90a2-0356caa4ae27' },
  { slug: 'tro-choi-dien-tu', name: 'Trò chơi điện tử', group: 'chu-de', tagId: '9438db5a-7e2a-4ac0-b39e-e0d95a34b8a8' },
  { slug: 'nu-phan-dien', name: 'Nữ phản diện', group: 'chu-de', tagId: 'd14322ac-4d6f-4e9b-afd9-629d5f4d8a41' },
  { slug: 'quan-doi', name: 'Quân đội', group: 'chu-de', tagId: 'ac72833b-c4e9-4878-b9db-6c8a4a99444a' },
  { slug: 'ac-quy', name: 'Ác quỷ', group: 'chu-de', tagId: '39730448-9a5f-48a2-85b0-a70db87b1233' },
  { slug: 'nau-an', name: 'Nấu ăn', group: 'chu-de', tagId: 'ea2bc92d-1c26-4930-9b7c-d5c0dc1b6869' },
  { slug: 'xac-song', name: 'Xác sống', group: 'chu-de', tagId: '631ef465-9aba-4afb-b0fc-ea10efe274a8' },
  { slug: 'shounen', name: 'Shounen (nam thiếu niên)', group: 'doi-tuong', demographic: 'shounen' },
  { slug: 'seinen', name: 'Seinen (nam trưởng thành)', group: 'doi-tuong', demographic: 'seinen' },
  { slug: 'shoujo', name: 'Shoujo (nữ thiếu niên)', group: 'doi-tuong', demographic: 'shoujo' },
  { slug: 'josei', name: 'Josei (nữ trưởng thành)', group: 'doi-tuong', demographic: 'josei' },
]

export const GENRE_GROUPS: Array<{ id: Genre['group']; label: string }> = [
  { id: 'the-loai', label: 'Thể loại' },
  { id: 'chu-de', label: 'Chủ đề' },
  { id: 'doi-tuong', label: 'Đối tượng' },
]

export const genreBySlug = (slug: string) => GENRES.find((genre) => genre.slug === slug)

// Đợt 6B: các bảng xếp hạng (menu "Xếp hạng ▾", cột Top trên trang chủ, trang /titles/[category]).
// MangaDex không có lượt xem theo ngày/tuần, nên "Top tuần/tháng" = truyện được theo dõi nhiều nhất
// trong số truyện có cập nhật trong 7/30 ngày qua; "Mọi lúc" = theo dõi nhiều nhất từ trước tới nay.
export const RANKINGS = [
  { href: '/titles/top-week', label: 'Top tuần' },
  { href: '/titles/top-month', label: 'Top tháng' },
  { href: '/titles/recommended', label: 'Theo dõi nhiều nhất' },
  { href: '/titles/top-rated', label: 'Đánh giá cao' },
  { href: '/titles/latest', label: 'Mới cập nhật' },
  { href: '/titles/recent', label: 'Truyện mới thêm' },
]
