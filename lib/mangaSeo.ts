// Đợt 15: thông tin truyện cho thẻ <title>/<meta>, Open Graph và JSON-LD của /manga/[id].
// Lấy thẳng từ MangaDex (Next lưu 1 ngày), mô tả tiếng Việt lấy từ bộ nhớ md:vi:v1 của Đợt 11–12 nếu kịp (≤ 1,5 s),
// không thì dùng mô tả tiếng Anh. Truyện 18+ (erotica, pornographic) gắn noindex.
import { cache } from 'react'
import { cleanDescription, translateDescriptions } from '@/lib/viDescriptions'

export type MangaSeo = {
  id: string
  title: string
  altTitles: string[]
  description: string
  cover: string | null
  author: string
  tags: string[]
  year: number | null
  status: string | null
  adult: boolean
}

const API = 'https://api.mangadex.org'
const META_LENGTH = 300

type Relation = { id?: string; type?: string; attributes?: { fileName?: string; name?: string } }
type MangaAttributes = {
  title?: Record<string, string>
  altTitles?: Array<Record<string, string>>
  description?: Record<string, string>
  tags?: Array<{ attributes?: { name?: Record<string, string> } }>
  year?: number | null
  status?: string | null
  contentRating?: string | null
}

const withTimeout = <T,>(promise: Promise<T>, ms: number, fallback: T) =>
  Promise.race([promise, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))])

export const loadMangaSeo = cache(async (id: string): Promise<MangaSeo | null> => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null
  try {
    const response = await fetch(`${API}/manga/${id}?includes[]=cover_art&includes[]=author`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Readora/1.0' },
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(6000),
    })
    if (!response.ok) return null
    const data = (await response.json()) as { data?: { attributes?: MangaAttributes; relationships?: Relation[] } }
    const attributes = data.data?.attributes
    if (!attributes) return null
    const relations = data.data?.relationships ?? []
    const altTitles = (attributes.altTitles ?? []).flatMap((item) => Object.values(item))
    const title = attributes.title?.en || (attributes.altTitles ?? []).find((item) => item.en)?.en || Object.values(attributes.title ?? {})[0] || 'Truyện'
    const english = cleanDescription(attributes.description?.en || Object.values(attributes.description ?? {})[0] || '', META_LENGTH)
    const vietnamese = attributes.description?.vi
      ? cleanDescription(attributes.description.vi, META_LENGTH)
      : english
        ? (await withTimeout(translateDescriptions([{ id, text: english }]), 1500, {} as Record<string, string>))[id]
        : ''
    const fileName = relations.find((item) => item.type === 'cover_art')?.attributes?.fileName
    return {
      id,
      title,
      altTitles: [...new Set(altTitles.filter((item) => item && item !== title))].slice(0, 8),
      description: vietnamese || english,
      cover: fileName ? `/api/image-proxy?url=${encodeURIComponent(`https://uploads.mangadex.org/covers/${id}/${fileName}.512.jpg`)}` : null,
      author: relations.find((item) => item.type === 'author')?.attributes?.name ?? '',
      tags: (attributes.tags ?? []).map((tag) => tag.attributes?.name?.en).filter((name): name is string => Boolean(name)),
      year: attributes.year ?? null,
      status: attributes.status ?? null,
      adult: attributes.contentRating === 'erotica' || attributes.contentRating === 'pornographic',
    }
  } catch {
    return null
  }
})
