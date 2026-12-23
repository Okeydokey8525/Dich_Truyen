import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import MangaDexCategoryPage from '@/components/MangaDexCategoryPage'
import { GENRES, genreBySlug } from '@/lib/genres'

// Đợt 6B: trang thể loại, ví dụ /the-loai/hanh-dong, /the-loai/shoujo.
export function generateStaticParams() {
  return GENRES.map((genre) => ({ slug: genre.slug }))
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params
  const genre = genreBySlug(slug)
  return genre ? { title: `Truyện ${genre.name}`, description: `Đọc và dịch truyện ${genre.name} (manga, manhwa, manhua) sang tiếng Việt trên Readora.`, alternates: { canonical: `/the-loai/${slug}` } } : {}
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  if (!genreBySlug(slug)) notFound()
  return <MangaDexCategoryPage category="genre" genreSlug={slug} />
}
