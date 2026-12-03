import MangaDexCategoryPage from '@/components/MangaDexCategoryPage'

export default async function Page({ params }: { params: Promise<{ category: string }> }) {
  const { category } = await params
  return <MangaDexCategoryPage category={category} />
}
