import type { Metadata } from 'next'
import { preload } from 'react-dom'
import HomeEntry from './HomeEntry'
import type { HomePrimary } from '@/components/MangaDexHome'

// Đợt 15: trang đọc cũng nằm ở "/" (?reader=1&…), canonical đưa mọi biến thể về trang chủ.
export const metadata: Metadata = { alternates: { canonical: '/' } }

// Đợt 9A: trang chủ là trang tĩnh. Gọi API trang chủ ngay từ <head> (song song với việc tải JS)
// thay vì đợi JS chạy xong mới gọi; fetch() trong MangaDexHome dùng lại phản hồi đã tải trước.
// Đợt 17: ngay khi dữ liệu trang chủ về (dùng lại yêu cầu tải trước ở trên), tải trước ảnh của truyện nổi bật đầu tiên:
// bản 512 px cho ảnh bìa, và trên màn ≥ 640 px thêm bản 256 px cho ảnh nền mờ. Bỏ qua trên trang đọc (?reader=1).
const HERO_PRELOAD_SCRIPT = `(function(){try{if(/[?&]reader=1(&|$)/.test(location.search))return;
fetch('/api/mangadex?action=home-primary',{mode:'cors',credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(d){
var c=d&&d.popularNew&&d.popularNew[0]&&d.popularNew[0].cover;if(!c)return;
(innerWidth<640?[[c,'high']]:[[c.replace('.512.jpg','.256.jpg'),'high'],[c,'auto']]).forEach(function(x){var l=document.createElement('link');l.rel='preload';l.as='image';l.href=x[0];l.setAttribute('fetchpriority',x[1]);document.head.appendChild(l)})}).catch(function(){})}catch(e){}})()`

// Đợt 17: trang chủ tĩnh làm mới mỗi 5 phút (ISR). Máy chủ lấy dữ liệu từ chính API trang chủ (bản đang chạy của web,
// CDN đã giữ sẵn) và vẽ sẵn khung "Truyện mới nổi bật" + lưới truyện vào HTML, nên điện thoại thấy nội dung trước khi
// JS chạy xong. Lấy lỗi/quá 4 s thì dùng khung chờ như trước.
export const revalidate = 300

const ownOrigin = () => {
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL
  return host ? `https://${host}` : `http://localhost:${process.env.PORT || 3000}`
}

async function loadHomePrimary(): Promise<HomePrimary | null> {
  try {
    const response = await fetch(`${ownOrigin()}/api/mangadex?action=home-primary`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { popularNew?: HomePrimary['popularNew'] | null; latest?: HomePrimary['latest'] }
    return data.popularNew?.length && data.latest?.length ? { popularNew: data.popularNew, latest: data.latest } : null
  } catch {
    return null
  }
}

// Trang đọc (?reader=1) dùng chung HTML tĩnh này: ẩn trang chủ vẽ sẵn trước khi trình duyệt kịp vẽ nó.
const READER_BOOT_SCRIPT = `if(/[?&]reader=1(&|$)/.test(location.search))document.documentElement.classList.add('readora-reader-boot')`

export default async function HomePage() {
  preload('/api/mangadex?action=home-primary', { as: 'fetch', crossOrigin: 'anonymous' })
  const initialPrimary = await loadHomePrimary()
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: READER_BOOT_SCRIPT }} />
      <script dangerouslySetInnerHTML={{ __html: HERO_PRELOAD_SCRIPT }} />
      <HomeEntry initialPrimary={initialPrimary} />
    </>
  )
}
