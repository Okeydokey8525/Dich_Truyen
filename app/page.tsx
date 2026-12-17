import { preload } from 'react-dom'
import HomeEntry from './HomeEntry'

// Đợt 9A: trang chủ là trang tĩnh. Gọi API trang chủ ngay từ <head> (song song với việc tải JS)
// thay vì đợi JS chạy xong mới gọi; fetch() trong MangaDexHome dùng lại phản hồi đã tải trước.
export default function HomePage() {
  preload('/api/mangadex?action=home-primary', { as: 'fetch', crossOrigin: 'anonymous' })
  return <HomeEntry />
}
