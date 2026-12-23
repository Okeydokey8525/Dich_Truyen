import type { MetadataRoute } from 'next'
import { SITE_URL } from '@/lib/site'

// Đợt 15: chặn máy tìm kiếm khỏi API và trang đọc (?reader=1). Googlebot chạy JS; nếu vào trang đọc
// nó sẽ kích hoạt OCR + dịch và tiêu hạn mức Google/Gemini. Ảnh bìa qua /api/image-proxy vẫn cho phép.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: ['/', '/api/image-proxy'],
      disallow: ['/api/', '/*reader=1', '/tu-truyen'],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  }
}
