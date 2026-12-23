import type { Metadata } from 'next'
import MangaDexCategoryPage from '@/components/MangaDexCategoryPage'
import { CATEGORY_INFO } from '@/lib/categories'

export async function generateMetadata({ params }: { params: Promise<{ category: string }> }): Promise<Metadata> {
  const { category } = await params
  const info = CATEGORY_INFO[category]
  return info
    ? { title: info.title, description: `${info.description} Đọc và dịch sang tiếng Việt trên Readora.`, alternates: { canonical: `/titles/${category}` } }
    : { title: 'Danh mục truyện', robots: { index: false, follow: true } }
}

export default async function Page({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params
  return <MangaDexCategoryPage category={category} />
}
