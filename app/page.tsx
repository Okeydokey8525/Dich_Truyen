import type { Metadata } from 'next'
import { preload } from 'react-dom'
import HomeEntry from './HomeEntry'

// Đợt 15: trang đọc cũng nằm ở "/" (?reader=1&…), canonical đưa mọi biến thể về trang chủ.
export const metadata: Metadata = { alternates: { canonical: '/' } }

// Đợt 9A: trang chủ là trang tĩnh. Gọi API trang chủ ngay từ <head> (song song với việc tải JS)
// thay vì đợi JS chạy xong mới gọi; fetch() trong MangaDexHome dùng lại phản hồi đã tải trước.
// Đợt 17: ngay khi dữ liệu trang chủ về (dùng lại yêu cầu tải trước ở trên), tải trước ảnh của truyện nổi bật đầu tiên:
// bản 256 px cho ảnh nền mờ (phần tử LCP) và bản 512 px cho ảnh bìa. Bỏ qua trên trang đọc (?reader=1).
const HERO_PRELOAD_SCRIPT = `(function(){try{if(/[?&]reader=1(&|$)/.test(location.search))return;
fetch('/api/mangadex?action=home-primary',{mode:'cors',credentials:'same-origin'}).then(function(r){return r.ok?r.json():null}).then(function(d){
var c=d&&d.popularNew&&d.popularNew[0]&&d.popularNew[0].cover;if(!c)return;
[[c.replace('.512.jpg','.256.jpg'),'high'],[c,'auto']].forEach(function(x){var l=document.createElement('link');l.rel='preload';l.as='image';l.href=x[0];l.setAttribute('fetchpriority',x[1]);document.head.appendChild(l)})}).catch(function(){})}catch(e){}})()`

export default function HomePage() {
  preload('/api/mangadex?action=home-primary', { as: 'fetch', crossOrigin: 'anonymous' })
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: HERO_PRELOAD_SCRIPT }} />
      <HomeEntry />
    </>
  )
}
