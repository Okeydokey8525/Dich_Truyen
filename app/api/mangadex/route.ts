import { NextRequest, NextResponse } from 'next/server'

const API = 'https://api.mangadex.org'
const headers = { Accept: 'application/json', 'User-Agent': 'Readora/1.0' }
const CATEGORY_PAGE_COUNT = 313

// MangaDex có sẵn ảnh bìa 256px (~40 KB) và 512px (~125 KB). Thẻ nhỏ dùng 256, banner/chi tiết dùng 512.
const coverUrl = (mangaId: string, fileName?: string | null, size: 256 | 512 = 256) =>
  fileName ? `/api/image-proxy?url=${encodeURIComponent(`https://uploads.mangadex.org/covers/${mangaId}/${fileName}.${size}.jpg`)}` : null

const legacyTitleOf = (attributes: any) =>
  attributes?.title?.en || Object.values(attributes?.title || {})[0] || 'ChÆ°a cÃ³ tiÃªu Ä‘á»'

const titleOf = (attributes: any) =>
  attributes?.title?.en ||
  attributes?.altTitles?.find((title: Record<string, string>) => title.en)?.en ||
  Object.values(attributes?.title || {})[0] ||
  legacyTitleOf(attributes)

const descriptionOf = (attributes: any) => {
  const description = attributes?.description || {}
  return description.en || Object.values(description)[0] || 'ChÆ°a cÃ³ mÃ´ táº£.'
}

const normalizeManga = (item: any, includedById?: Map<string, any>, coverSize: 256 | 512 = 256) => {
  const cover = item.relationships?.find((relation: any) => relation.type === 'cover_art')
  const authorRelation = item.relationships?.find((relation: any) => relation.type === 'author')
  const author = authorRelation?.id ? includedById?.get(authorRelation.id) : null
  return {
    id: item.id,
    title: titleOf(item.attributes),
    description: descriptionOf(item.attributes),
    status: item.attributes?.status || null,
    year: item.attributes?.year || null,
    contentRating: item.attributes?.contentRating || null,
    tags: (item.attributes?.tags || [])
      .map((tag: any) => tag.attributes?.name?.en || Object.values(tag.attributes?.name || {})[0])
      .filter(Boolean),
    cover: coverUrl(item.id, cover?.attributes?.fileName, coverSize),
    author: author?.attributes?.name || authorRelation?.attributes?.name || '',
  }
}

const normalizeLatestChapter = (chapter: any, includedById: Map<string, any>, coverByManga: Map<string, any>) => {
  const mangaRelation = chapter.relationships?.find((relation: any) => relation.type === 'manga')
  const mangaEntity = mangaRelation?.id ? includedById.get(mangaRelation.id) : null
  const manga = mangaEntity?.attributes || mangaRelation?.attributes || {}
  const mangaId = mangaRelation?.id || ''
  return {
    id: mangaId,
    chapterId: chapter.id,
    title: titleOf(manga),
    description: descriptionOf(manga),
    status: manga.status || null,
    year: manga.year || null,
    contentRating: manga.contentRating || null,
    tags: (manga.tags || [])
      .map((tag: any) => tag.attributes?.name?.en || Object.values(tag.attributes?.name || {})[0])
      .filter(Boolean),
    cover: coverUrl(mangaId, coverByManga.get(mangaId)?.attributes?.fileName),
    chapter: chapter.attributes?.chapter || 'Oneshot',
    chapterTitle: chapter.attributes?.title || '',
    group: (() => {
      const relation = chapter.relationships?.find((item: any) => item.type === 'scanlation_group')
      return includedById.get(relation?.id)?.attributes?.name || relation?.attributes?.name || ''
    })(),
    publishedAt: chapter.attributes?.publishAt || null,
    language: chapter.attributes?.translatedLanguage || null,
  }
}

const fetchJson = async (url: string) => {
  const response = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`MangaDex API tráº£ vá» ${response.status}`)
  return response.json()
}

const fetchJsonWithRetry = async (url: string) => {
  let lastError: unknown
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await fetchJson(url)
    } catch (error) {
      lastError = error
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 350))
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Không kết nối được MangaDex API')
}

// Dữ liệu MangaDex công khai, đổi chậm: cho CDN (Vercel) giữ vài phút để
// người sau không phải chờ MangaDex trả lời lại (trước đây trang chủ mất 1–4 s mỗi lần).
const publicCacheHeaders = (sMaxAge: number) => ({
  'Cache-Control': `public, max-age=60, s-maxage=${sMaxAge}, stale-while-revalidate=${sMaxAge * 6}`,
})

// Thứ tự ưu tiên khi một số chương có nhiều bản dịch: tiếng Anh, tiếng Việt, bản raw
// Nhật/Hàn/Trung, rồi mới tới ngôn ngữ khác (vẫn giữ, vì nhiều truyện chỉ có bản đó).
const CHAPTER_LANGUAGE_PRIORITY = ['en', 'vi', 'ja', 'ko', 'zh', 'zh-hk']
const chapterLanguageRank = (language: string | null) => {
  const index = CHAPTER_LANGUAGE_PRIORITY.indexOf(language ?? '')
  return index === -1 ? CHAPTER_LANGUAGE_PRIORITY.length : index
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams
    const action = params.get('action') || 'home'

    if (action === 'detail') {
      const id = params.get('id')
      if (!id) return NextResponse.json({ error: 'Thiáº¿u manga id' }, { status: 400 })

      const mangaResponse = await fetchJsonWithRetry(`${API}/manga/${encodeURIComponent(id)}?includes[]=cover_art&includes[]=author&includes[]=artist`)
      const manga = normalizeManga(mangaResponse.data, undefined, 512)
      const fetchFeed = async (languages?: string[]) => {
        const feedParams = new URLSearchParams({ limit: '500', offset: '0', 'order[chapter]': 'desc' })
        feedParams.append('includes[]', 'scanlation_group')
        languages?.forEach((language) => feedParams.append('translatedLanguage[]', language))
        return fetchJsonWithRetry(`${API}/manga/${encodeURIComponent(id)}/feed?${feedParams}`)
      }
      // Readora dÃ¹ng Google Lens Ä‘á»ƒ dá»‹ch nÃªn láº¥y toÃ n bá»™ chapter, khÃ´ng lá»c ngÃ´n ngá»¯.
      const feedResponse = await fetchFeed()
      const allChapters = (feedResponse.data || []).map((chapter: any) => ({
        id: chapter.id,
        chapter: chapter.attributes?.chapter || 'Oneshot',
        title: chapter.attributes?.title || '',
        volume: chapter.attributes?.volume || null,
        language: chapter.attributes?.translatedLanguage || null,
        pages: chapter.attributes?.pages || 0,
        publishedAt: chapter.attributes?.publishedAt || null,
        external: Boolean(chapter.attributes?.externalUrl),
      }))
      // Chương "link ngoài" (bản chính thức, ví dụ MangaPlus) có 0 trang trên MangaDex:
      // mở ra chỉ báo lỗi "MangaDex không trả về ảnh", nên không đưa vào danh sách.
      const readableChapters = allChapters.filter((chapter: typeof allChapters[number]) =>
        !chapter.external && chapter.pages > 0)
      const chapters = Array.from(
        readableChapters.reduce((groups: Map<string, typeof allChapters[number]>, chapter: typeof allChapters[number]) => {
          const current = groups.get(chapter.chapter)
          if (!current || chapterLanguageRank(chapter.language) < chapterLanguageRank(current.language)) groups.set(chapter.chapter, chapter)
          return groups
        }, new Map()).values(),
      )
      return NextResponse.json({ manga, chapters, chapterCount: chapters.length }, { headers: publicCacheHeaders(300) })
    }

    const query = params.get('q')?.trim() || ''
    const category = params.get('category')
    const fetchList = async (order: string, limit = 18, extra?: Record<string, string>, includeAllContentRatings = false) => {
      const search = new URLSearchParams({ limit: String(limit), offset: '0', 'includes[]': 'cover_art', ...extra })
      search.set(`order[${order}]`, 'desc')
      if (!includeAllContentRatings) {
        search.append('contentRating[]', 'safe')
        search.append('contentRating[]', 'suggestive')
      }
      search.set('hasAvailableChapters', 'true')
      if (query) search.set('title', query)
      const response = await fetchJsonWithRetry(`${API}/manga?${search}`)
      return (response.data || []).map((item: any) => normalizeManga(item))
    }
    const fetchPagedList = async (order: string, page: number, limit = 24, includeAllContentRatings = false, originalLanguages: string[] = []) => {
      const search = new URLSearchParams({ limit: String(limit), offset: String(page * limit), 'includes[]': 'cover_art' })
      originalLanguages.forEach((language) => search.append('originalLanguage[]', language))
      search.set(`order[${order}]`, 'desc')
      if (!includeAllContentRatings) {
        search.append('contentRating[]', 'safe')
        search.append('contentRating[]', 'suggestive')
      }
      search.set('hasAvailableChapters', 'true')
      if (query) search.set('title', query)
      const response = await fetchJsonWithRetry(`${API}/manga?${search}`)
      const manga = (response.data || []).map((item: any) => normalizeManga(item))
      return { manga, total: typeof response.total === 'number' && response.total > 0 ? response.total : null, hasNextPage: manga.length === limit }
    }
    if (action === 'search') {
      if (!query) return NextResponse.json({ manga: [] })
      const page = Math.max(0, Number.parseInt(params.get('page') || '0', 10) || 0)
      const pageSize = 24
      const result = await fetchPagedList('relevance', page, pageSize, true)
      const pageCount = result.total ? Math.max(1, Math.ceil(result.total / pageSize)) : undefined
      return NextResponse.json({ ...result, query, page, pageSize, pageCount }, { headers: publicCacheHeaders(300) })
    }
    if (action === 'category') {
      const categoryOrders: Record<string, string> = {
        latest: 'latestUploadedChapter',
        recommended: 'followedCount',
        selfpublished: 'createdAt',
        seasonal: 'updatedAt',
        recent: 'createdAt',
        'recently-updated': 'updatedAt',
        // Đợt 5C: lọc theo nước gốc (MangaDex originalLanguage), xếp theo chương mới nhất.
        manga: 'latestUploadedChapter',
        manhwa: 'latestUploadedChapter',
        manhua: 'latestUploadedChapter',
      }
      const categoryOrigins: Record<string, string[]> = { manga: ['ja'], manhwa: ['ko'], manhua: ['zh', 'zh-hk'] }
      const order = category ? categoryOrders[category] : undefined
      if (!order) return NextResponse.json({ error: 'Danh má»¥c MangaDex khÃ´ng há»£p lá»‡' }, { status: 400 })
      const requestedPage = Math.max(0, Number.parseInt(params.get('page') || '0', 10) || 0)
      const page = Math.min(requestedPage, CATEGORY_PAGE_COUNT - 1)
      const result = await fetchPagedList(order, page, 24, false, categoryOrigins[category || ''] || [])
      const pageSize = 24
      const total = Math.min(result.total ?? CATEGORY_PAGE_COUNT * pageSize, CATEGORY_PAGE_COUNT * pageSize)
      return NextResponse.json({ ...result, total, hasNextPage: page + 1 < CATEGORY_PAGE_COUNT && result.hasNextPage, category, page, pageSize, pageCount: CATEGORY_PAGE_COUNT }, { headers: publicCacheHeaders(300) })
    }
    const fetchLatestUpdates = async () => {
      const search = new URLSearchParams({
        // Lấy dư chapter để sau khi gom theo manga vẫn đủ 18 truyện khác nhau.
        limit: '100',
        offset: '0',
        'order[readableAt]': 'desc',
        'includes[]': 'manga',
      })
      search.append('includes[]', 'scanlation_group')
      search.append('contentRating[]', 'safe')
      search.append('contentRating[]', 'suggestive')
      const response = await fetchJsonWithRetry(`${API}/chapter?${search}`)
      const includedById = new Map<string, any>((response.included || []).map((item: any) => [item.id, item] as [string, any]))
      const mangaIds = Array.from(new Set((response.data || [])
        .map((chapter: any) => chapter.relationships?.find((relation: any) => relation.type === 'manga')?.id)
        .filter(Boolean))) as string[]
      const coverByManga = new Map<string, any>()
      if (mangaIds.length > 0) {
        const coverSearch = new URLSearchParams({ limit: '100' })
        mangaIds.forEach((id) => coverSearch.append('manga[]', id))
        const coverResponse = await fetchJsonWithRetry(`${API}/cover?${coverSearch}`)
        for (const cover of coverResponse.data || []) {
          const mangaId = cover.relationships?.find((relation: any) => relation.type === 'manga')?.id
          if (mangaId && !coverByManga.has(mangaId)) coverByManga.set(mangaId, cover)
        }

        // Một số cover không được trả về đầy đủ từ /cover khi truyền nhiều manga[];
        // lấy lại cover_art trực tiếp từ manga để không hiển thị "No cover" sai.
        const missingMangaIds = mangaIds.filter((id) => !coverByManga.has(id))
        if (missingMangaIds.length > 0) {
          const mangaSearch = new URLSearchParams({ limit: '100', 'includes[]': 'cover_art' })
          missingMangaIds.forEach((id) => mangaSearch.append('ids[]', id))
          const mangaResponse = await fetchJsonWithRetry(`${API}/manga?${mangaSearch}`)
          for (const manga of mangaResponse.data || []) {
            const coverRelation = manga.relationships?.find((relation: any) => relation.type === 'cover_art')
            if (coverRelation?.attributes?.fileName) {
              coverByManga.set(manga.id, { attributes: { fileName: coverRelation.attributes.fileName } })
            }
          }
        }
      }
      const latestByManga = new Map<string, any>()
      for (const chapter of response.data || []) {
        const mangaId = chapter.relationships?.find((relation: any) => relation.type === 'manga')?.id
        if (mangaId && !latestByManga.has(mangaId)) latestByManga.set(mangaId, chapter)
      }
      return Array.from(latestByManga.values())
        .map((chapter: any) => normalizeLatestChapter(chapter, includedById, coverByManga))
        .filter((item: any) => item.id)
        .slice(0, 18)
    }
    const fetchPopularNewTitles = async () => {
      const createdAtSince = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 19)
      const search = new URLSearchParams({
        limit: '10',
        offset: '0',
        'order[followedCount]': 'desc',
        createdAtSince,
        hasAvailableChapters: 'true',
        'includes[]': 'cover_art',
      })
      search.append('includes[]', 'author')
      const response = await fetchJsonWithRetry(`${API}/manga?${search}`)
      const includedById = new Map<string, any>((response.included || []).map((item: any) => [item.id, item] as [string, any]))
      return (response.data || []).map((item: any) => normalizeManga(item, includedById, 512))
    }
    const [popularNew, recommended, latest, recentlyAdded, recentlyUpdated] = await Promise.all([
      fetchPopularNewTitles(),
      fetchList('followedCount', 18, undefined, true),
      fetchLatestUpdates(),
      fetchList('createdAt', 18),
      fetchList('updatedAt', 18),
    ])
    return NextResponse.json({
      manga: recommended,
      sections: { popularNew, recommended, latest, recentlyAdded, selfPublished: [], recentlyUpdated },
    }, {
      headers: publicCacheHeaders(300),
    })
  } catch (error) {
    console.error('[MangaDex API]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'KhÃ´ng láº¥y Ä‘Æ°á»£c dá»¯ liá»‡u MangaDex' }, { status: 502 })
  }
}


