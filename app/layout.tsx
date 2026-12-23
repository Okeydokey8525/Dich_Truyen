import Script from 'next/script'
import './globals.css'
import type { Metadata } from 'next'
import { Suspense, type ReactNode } from 'react'
import AnalyticsTracker from '@/components/AnalyticsTracker'
import { THEME_INIT_SCRIPT } from '@/lib/themeScript'
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL } from '@/lib/site'

// Đợt 15: tiêu đề/mô tả tiếng Việt, mẫu tiêu đề "… | Readora" cho các trang con, Open Graph mặc định.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: 'Readora – Đọc và dịch truyện tranh sang tiếng Việt', template: '%s | Readora' },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  keywords: ['đọc truyện tranh', 'dịch manga', 'manga tiếng Việt', 'manhwa', 'manhua', 'dịch truyện tranh tự động'],
  openGraph: {
    type: 'website',
    siteName: SITE_NAME,
    locale: 'vi_VN',
    title: 'Readora – Đọc và dịch truyện tranh sang tiếng Việt',
    description: SITE_DESCRIPTION,
    images: [{ url: '/upload/logo.png', alt: SITE_NAME }],
  },
  twitter: { card: 'summary' },
  icons: {
    icon: [
      { url: '/upload/logo.png?v=2', type: 'image/png' },
      { url: '/upload/logo.png?v=2', type: 'image/png', sizes: '192x192' },
    ],
    apple: '/upload/logo.png?v=2',
  },
}

export default function RootLayout({
  children,
}: {
  children: ReactNode
}) {
  return (
    <html lang="vi" data-theme="light" suppressHydrationWarning>
      <head>
        {/* Đợt 6A: đặt sáng/tối trước khi vẽ trang để không chớp màu (lib/themeScript.ts). */}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <meta name="google-adsense-account" content="ca-pub-3558900564632115"></meta>
      <meta name="google-site-verification" content="3Rki2vSPK39LR6h_QEZh9t96z4Z4ZVV06PZiYW_6kiY" />
      <body>
        <Suspense fallback={null}>
          <AnalyticsTracker />
        </Suspense>

        {/* Chỉ gửi Google Analytics từ bản build production; chạy `npm run dev` ở máy
            không làm sai số liệu của web thật. trackEvent tự bỏ qua khi không có gtag. */}
        {process.env.NODE_ENV === 'production' && (
          <>
            <Script
              src="https://www.googletagmanager.com/gtag/js?id=G-YYVPXWZLF8"
              strategy="afterInteractive"
            />

            <Script id="google-analytics" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());

                gtag('config', 'G-YYVPXWZLF8', { send_page_view: false });
              `}
            </Script>
          </>
        )}
        <div className="hidden">
          Readora được duy trì bằng quảng cáo để giữ web hoạt động miễn phí.
          Nếu quảng cáo hữu ích với bạn, hãy cân nhắc ủng hộ bằng cách tương tác với chúng. Cảm ơn bạn ❤️
          Ads help keep Readora free and running for everyone ❤️
        </div>
        {children}

        <footer className="border-t border-line bg-surface px-4 py-5 text-center text-sm text-muted">
          <span>Hỗ trợ • Liên hệ • Góp ý:</span>{' '}
          
          <a
            href="mailto:tranthanhnguyenviet@gmail.com"
            className="underline underline-offset-4 hover:text-accent-fg"
          >
            tranthanhnguyenviet@gmail.com
          </a>

          <span className="mx-2">•</span>

          <a
            href="/privacy"
            className="hover:text-accent-fg"
          >
            Quyền riêng tư
          </a>
        </footer>
      </body>
    </html>
  )
}
