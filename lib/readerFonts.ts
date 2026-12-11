import { Patrick_Hand } from 'next/font/google'

// Đợt 5G: phông chữ dịch kiểu truyện tranh, có đủ dấu tiếng Việt (Lương chọn từ bảng xem thử 05/12).
// next/font tải phông lúc build và phục vụ từ chính web (không gọi Google khi người đọc mở trang).
// preload: false vì chỉ trang đọc dùng tới; trình duyệt tải (~vài chục KB) khi có chữ dịch đầu tiên.
// Patrick Hand chỉ có độ đậm 400: dùng 400 để chữ không bị trình duyệt tô đậm giả.
export const patrickHand = Patrick_Hand({
  weight: '400',
  subsets: ['latin', 'vietnamese'],
  display: 'swap',
  preload: false,
  fallback: ['Comic Sans MS', 'Arial Rounded MT Bold', 'Arial', 'sans-serif'],
})

export const COMIC_FONT_FAMILY = patrickHand.style.fontFamily
export const COMIC_FONT_WEIGHT = 400
