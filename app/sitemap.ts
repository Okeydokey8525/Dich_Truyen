import type { MetadataRoute } from 'next'
import { CATEGORY_INFO } from '@/lib/categories'
import { GENRES } from '@/lib/genres'
import { SITE_URL } from '@/lib/site'

// Đợt 15: sitemap gồm trang tĩnh, danh mục, thể loại và ~300 truyện được theo dõi nhiều nhất trên MangaDex
// (an toàn + gợi cảm, bỏ 18+). Làm mới mỗi ngày; MangaDex lỗi thì vẫn trả phần tĩnh.
export const revalidate = 86400

const TOP_MANGA_PAGES = 3

async function topMangaIds(): Promise<Array<{ id: string; updatedAt?: string }>> {
  const results: Array<{ id: string; updatedAt?: string }> = []
  for (let page = 0; page < TOP_MANGA_PAGES; page += 1) {
    const params = new URLSearchParams({ limit: '100', offset: String(page * 100), 'order[followedCount]': 'desc' })
    params.append('contentRating[]', 'safe')
    params.append('contentRating[]', 'suggestive')
    params.append('availableTranslatedLanguage[]', 'en')
    try {
      const response = await fetch(`https://api.mangadex.org/manga?${params}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'Readora/1.0' },
        next: { revalidate: 86400 },
        signal: AbortSignal.timeout(8000),
      })
      if (!response.ok) break
      const data = (await response.json()) as { data?: Array<{ id: string; attributes?: { updatedAt?: string } }> }
      results.push(...(data.data ?? []).map((item) => ({ id: item.id, updatedAt: item.attributes?.updatedAt })))
    } catch {
      break
    }
  }
  return results
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date()
  const page = (path: string, changeFrequency: 'daily' | 'weekly' | 'monthly', priority: number) =>
    ({ url: `${SITE_URL}${path}`, lastModified: now, changeFrequency, priority })
  const manga = await topMangaIds()
  return [
    page('/', 'daily', 1),
    page('/search', 'weekly', 0.5),
    ...Object.keys(CATEGORY_INFO).map((key) => page(`/titles/${key}`, 'daily', 0.7)),
    ...GENRES.map((genre) => page(`/the-loai/${genre.slug}`, 'daily', 0.7)),
    page('/sources', 'monthly', 0.3),
    page('/about', 'monthly', 0.3),
    page('/support', 'monthly', 0.3),
    page('/privacy', 'monthly', 0.2),
    ...manga.map((item) => ({
      url: `${SITE_URL}/manga/${item.id}`,
      lastModified: item.updatedAt ? new Date(item.updatedAt) : now,
      changeFrequency: 'weekly' as const,
      priority: 0.6,
    })),
  ]
}
