import type { Metadata } from 'next'
import { Suspense } from 'react'
import MangaDetailClient from './MangaDetailClient'
import { loadMangaSeo, type MangaSeo } from '@/lib/mangaSeo'
import { SITE_NAME, SITE_URL } from '@/lib/site'

// Đợt 15: phần server của trang truyện. Thêm tiêu đề, mô tả, ảnh bìa cho Google/Facebook và JSON-LD;
// giao diện vẫn do MangaDetailClient vẽ như trước.
type Props = { params: Promise<{ id: string }> }

const metaDescription = (seo: MangaSeo) => {
  const full = `Đọc ${seo.title} và dịch sang tiếng Việt trên Readora. ${seo.description.replace(/\s+/g, ' ').trim()}`.trim()
  return full.length <= 300 ? full : `${full.slice(0, 297).replace(/\s+\S*$/, '')}…`
}

// Google hiện ~60 ký tự: tên ngắn thì thêm lời giới thiệu, tên dài thì cắt ở ranh giới từ.
const pageTitle = (title: string) => title.length <= 34
  ? `${title} – Đọc truyện dịch tiếng Việt`
  : title.length <= 60 ? title : `${title.slice(0, 57).replace(/\s+\S*$/, '')}…`

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  const seo = await loadMangaSeo(id)
  if (!seo) return { title: 'Truyện', alternates: { canonical: `/manga/${id}` } }
  const description = metaDescription(seo)
  return {
    title: pageTitle(seo.title),
    description,
    alternates: { canonical: `/manga/${id}` },
    robots: seo.adult ? { index: false, follow: true } : undefined,
    openGraph: {
      type: 'book',
      title: seo.title,
      description,
      url: `/manga/${id}`,
      siteName: SITE_NAME,
      locale: 'vi_VN',
      ...(seo.cover ? { images: [{ url: seo.cover, width: 512, alt: seo.title }] } : {}),
    },
    twitter: { card: seo.cover ? 'summary_large_image' : 'summary', title: seo.title, description },
  }
}

const jsonLd = (seo: MangaSeo) => JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'ComicSeries',
  name: seo.title,
  ...(seo.altTitles.length ? { alternateName: seo.altTitles } : {}),
  description: seo.description,
  url: `${SITE_URL}/manga/${seo.id}`,
  ...(seo.cover ? { image: `${SITE_URL}${seo.cover}` } : {}),
  ...(seo.author ? { author: { '@type': 'Person', name: seo.author } } : {}),
  ...(seo.tags.length ? { genre: seo.tags } : {}),
  ...(seo.year ? { datePublished: String(seo.year) } : {}),
}).replace(/</g, '\\u003c')

// JSON-LD nằm trong Suspense: khung trang gửi ngay, không chờ MangaDex.
async function MangaJsonLd({ id }: { id: string }) {
  const seo = await loadMangaSeo(id)
  return seo && !seo.adult ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(seo) }} /> : null
}

export default async function MangaPage({ params }: Props) {
  const { id } = await params
  return (
    <>
      <Suspense fallback={null}><MangaJsonLd id={id} /></Suspense>
      <MangaDetailClient id={id} />
    </>
  )
}
