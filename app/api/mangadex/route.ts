import { NextRequest, NextResponse } from 'next/server'
import { genreBySlug } from '@/lib/genres'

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
    // Đợt 6C: mã thẻ và đối tượng để trang truyện nối sang trang thể loại.
    tagIds: (item.attributes?.tags || []).map((tag: { id?: string }) => tag.id).filter(Boolean),
    demographic: item.attributes?.publicationDemographic || null,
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

// Đợt 6B: MangaDex không có lượt xem theo tuần/tháng. Top tuần/tháng = truyện có cập nhật
// (updatedAt của truyện, đổi khi có chương mới) trong 7/30 ngày qua, xếp theo lượt theo dõi.
const sinceDays = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 19)
const rankingFilter = (category: string): Array<[string, string]> => {
  if (category === 'top-week') return [['updatedAtSince', sinceDays(7)]]
  if (category === 'top-month') return [['updatedAtSince', sinceDays(30)]]
  return []
}

// Lượt theo dõi + điểm đánh giá của nhiều truyện trong một lần gọi (/statistics/manga).
const fetchStatistics = async (ids: string[]) => {
  const stats = new Map<string, { follows: number | null; rating: number | null }>()
  if (ids.length === 0) return stats
  const search = new URLSearchParams()
  ids.forEach((id) => search.append('manga[]', id))
  try {
    const response = await fetchJsonWithRetry(`${API}/statistics/manga?${search}`)
    for (const [id, value] of Object.entries<{ follows?: number; rating?: { average?: number | null; bayesian?: number | null } }>(response.statistics || {})) {
      const rating = value?.rating?.bayesian ?? value?.rating?.average
      stats.set(id, { follows: typeof value?.follows === 'number' ? value.follows : null, rating: typeof rating === 'number' ? Math.round(rating * 100) / 100 : null })
    }
  } catch (error) {
    console.warn('[MangaDex API] không lấy được thống kê:', error instanceof Error ? error.message : error)
  }
  return stats
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams
    const action = params.get('action') || 'home'

    if (action === 'detail') {
      const id = params.get('id')
      if (!id) return NextResponse.json({ error: 'Thiếu manga id' }, { status: 400 })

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
      // Đợt 6C: lượt theo dõi + điểm (lỗi thì bỏ qua, trang vẫn hiện).
      const stats = (await fetchStatistics([manga.id])).get(manga.id)
      return NextResponse.json({ manga: { ...manga, follows: stats?.follows ?? null, rating: stats?.rating ?? null }, chapters, chapterCount: chapters.length }, { headers: publicCacheHeaders(300) })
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
    const fetchPagedList = async (order: string, page: number, limit = 24, includeAllContentRatings = false, originalLanguages: string[] = [], extra: Array<[string, string]> = []) => {
      const search = new URLSearchParams({ limit: String(limit), offset: String(page * limit), 'includes[]': 'cover_art' })
      originalLanguages.forEach((language) => search.append('originalLanguage[]', language))
      extra.forEach(([key, value]) => search.append(key, value))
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
      // Đợt 6C: tìm nâng cao. Không có từ khóa nhưng có bộ lọc vẫn trả danh sách.
      // genres / exclude: slug trong lib/genres.ts (thẻ phải có TẤT CẢ thể loại chọn; đối tượng chọn nhiều = một trong số đó).
      const list = (name: string) => (params.get(name) || '').split(',').map((value) => value.trim()).filter(Boolean)
      const included = list('genres').map(genreBySlug).filter((genre): genre is NonNullable<typeof genre> => Boolean(genre))
      const excluded = list('exclude').map(genreBySlug).filter((genre): genre is NonNullable<typeof genre> => Boolean(genre?.tagId))
      const statuses = list('status').filter((value) => ['ongoing', 'completed', 'hiatus', 'cancelled'].includes(value))
      const originMap: Record<string, string[]> = { ja: ['ja'], ko: ['ko'], zh: ['zh', 'zh-hk'] }
      const origins = list('origin').flatMap((value) => originMap[value] ?? [])
      const sortMap: Record<string, string> = { relevance: 'relevance', latest: 'latestUploadedChapter', popular: 'followedCount', rating: 'rating', newest: 'createdAt' }
      const requestedSort = params.get('sort') || ''
      const sort = sortMap[requestedSort] ? requestedSort : query ? 'relevance' : 'latest'
      const order = sort === 'relevance' && !query ? sortMap.latest : sortMap[sort]
      const hasFilters = included.length + excluded.length + statuses.length + origins.length > 0
      if (!query && !hasFilters && !requestedSort) return NextResponse.json({ manga: [], total: 0, pageCount: 0, page: 0 })
      const extra: Array<[string, string]> = []
      included.forEach((genre) => {
        if (genre.tagId) extra.push(['includedTags[]', genre.tagId])
        if (genre.demographic) extra.push(['publicationDemographic[]', genre.demographic])
      })
      excluded.forEach((genre) => extra.push(['excludedTags[]', genre.tagId as string]))
      statuses.forEach((status) => extra.push(['status[]', status]))
      const page = Math.max(0, Number.parseInt(params.get('page') || '0', 10) || 0)
      const pageSize = 24
      // MangaDex chỉ cho offset + limit ≤ 10000.
      const maxPage = Math.floor(10000 / pageSize) - 1
      const result = await fetchPagedList(order, Math.min(page, maxPage), pageSize, true, origins, extra)
      const pageCount = result.total ? Math.min(maxPage + 1, Math.max(1, Math.ceil(result.total / pageSize))) : 0
      return NextResponse.json({ ...result, query, sort, page, pageSize, pageCount }, { headers: publicCacheHeaders(300) })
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
        // Đợt 6B: bảng xếp hạng (xem RANKINGS trong lib/genres.ts).
        'top-week': 'followedCount',
        'top-month': 'followedCount',
        'top-rated': 'rating',
      }
      const categoryOrigins: Record<string, string[]> = { manga: ['ja'], manhwa: ['ko'], manhua: ['zh', 'zh-hk'] }
      const order = category ? categoryOrders[category] : undefined
      if (!order) return NextResponse.json({ error: 'Danh mục MangaDex không hợp lệ' }, { status: 400 })
      const requestedPage = Math.max(0, Number.parseInt(params.get('page') || '0', 10) || 0)
      const extra = rankingFilter(category || '')
      const pageSize = 24
      // Danh mục có lọc thì số trang tính theo tổng thật; danh mục cũ giữ 313 trang như trước.
      const limitPages = (total: number | null) => extra.length > 0 && total ? Math.min(CATEGORY_PAGE_COUNT, Math.max(1, Math.ceil(total / pageSize))) : CATEGORY_PAGE_COUNT
      const page = Math.min(requestedPage, CATEGORY_PAGE_COUNT - 1)
      const result = await fetchPagedList(order, page, pageSize, false, categoryOrigins[category || ''] || [], extra)
      const pageCount = limitPages(result.total)
      const total = Math.min(result.total ?? CATEGORY_PAGE_COUNT * pageSize, pageCount * pageSize)
      return NextResponse.json({ ...result, total, hasNextPage: page + 1 < pageCount && result.hasNextPage, category, page, pageSize, pageCount }, { headers: publicCacheHeaders(300) })
    }
    // Đợt 6B: 3 chương mới nhất của từng truyện (ô truyện trang chủ). Gọi sau khi trang chủ đã hiện,
    // tối đa 18 truyện, 3 yêu cầu song song để không vượt giới hạn ~5 yêu cầu/giây của MangaDex.
    if (action === 'recent-chapters') {
      const ids = (params.get('ids') || '').split(',').filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 18)
      const result: Record<string, Array<{ id: string; chapter: string; publishedAt: string | null; language: string | null }>> = {}
      for (let start = 0; start < ids.length; start += 3) {
        await Promise.all(ids.slice(start, start + 3).map(async (id) => {
          try {
            const feed = new URLSearchParams({ limit: '20', 'order[readableAt]': 'desc' })
            feed.append('contentRating[]', 'safe')
            feed.append('contentRating[]', 'suggestive')
            feed.append('contentRating[]', 'erotica')
            const response = await fetchJsonWithRetry(`${API}/manga/${id}/feed?${feed}`)
            const list: typeof result[string] = []
            for (const chapter of response.data || []) {
              if (chapter.attributes?.externalUrl || !(chapter.attributes?.pages > 0)) continue
              const number = chapter.attributes?.chapter || 'Oneshot'
              if (list.some((item) => item.chapter === number)) continue
              list.push({ id: chapter.id, chapter: number, publishedAt: chapter.attributes?.readableAt || chapter.attributes?.publishAt || null, language: chapter.attributes?.translatedLanguage || null })
              if (list.length === 3) break
            }
            result[id] = list
          } catch {
            result[id] = []
          }
        }))
      }
      return NextResponse.json({ chapters: result }, { headers: publicCacheHeaders(600) })
    }
    // Đợt 6B: trang thể loại /the-loai/[slug]: lọc theo thẻ MangaDex hoặc đối tượng độc giả.
    if (action === 'genre') {
      const genre = genreBySlug(params.get('slug') || '')
      if (!genre) return NextResponse.json({ error: 'Không có thể loại này' }, { status: 400 })
      const sort = params.get('sort') === 'popular' ? 'followedCount' : 'latestUploadedChapter'
      const pageSize = 24
      const page = Math.min(Math.max(0, Number.parseInt(params.get('page') || '0', 10) || 0), CATEGORY_PAGE_COUNT - 1)
      const extra: Array<[string, string]> = genre.tagId
        ? [['includedTags[]', genre.tagId]]
        : [['publicationDemographic[]', genre.demographic as string]]
      const result = await fetchPagedList(sort, page, pageSize, false, [], extra)
      const pageCount = result.total ? Math.min(CATEGORY_PAGE_COUNT, Math.max(1, Math.ceil(result.total / pageSize))) : page + (result.hasNextPage ? 2 : 1)
      return NextResponse.json({ ...result, hasNextPage: page + 1 < pageCount && result.hasNextPage, genre, page, pageSize, pageCount }, { headers: publicCacheHeaders(300) })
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
      // Đợt 6B: mỗi truyện giữ tối đa 3 chương mới (khác số chương) để ô truyện hiện 3 dòng như NetTruyen.
      const recentByManga = new Map<string, Array<{ id: string; chapter: string; publishedAt: string | null; language: string | null }>>()
      for (const chapter of response.data || []) {
        const mangaId = chapter.relationships?.find((relation: any) => relation.type === 'manga')?.id
        if (!mangaId) continue
        if (!latestByManga.has(mangaId)) latestByManga.set(mangaId, chapter)
        const list = recentByManga.get(mangaId) ?? []
        const number = chapter.attributes?.chapter || 'Oneshot'
        if (list.length < 3 && !list.some((item) => item.chapter === number)) {
          list.push({ id: chapter.id, chapter: number, publishedAt: chapter.attributes?.publishAt || null, language: chapter.attributes?.translatedLanguage || null })
        }
        recentByManga.set(mangaId, list)
      }
      return Array.from(latestByManga.values())
        .map((chapter: any) => normalizeLatestChapter(chapter, includedById, coverByManga))
        .filter((item: any) => item.id)
        .map((item: ReturnType<typeof normalizeLatestChapter>) => ({ ...item, recentChapters: recentByManga.get(item.id) ?? [] }))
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
    // Đợt 6B: cột Top trên trang chủ (10 truyện mỗi bảng, kèm lượt theo dõi).
    const fetchTop = async (category: 'top-week' | 'top-month' | 'all') => {
      const result = await fetchPagedList('followedCount', 0, 10, false, [], category === 'all' ? [] : rankingFilter(category))
      return result.manga
    }
    const [popularNew, recommended, latest, recentlyAdded, recentlyUpdated, topWeek, topMonth, topAll] = await Promise.all([
      fetchPopularNewTitles(),
      fetchList('followedCount', 18, undefined, true),
      fetchLatestUpdates(),
      fetchList('createdAt', 18),
      fetchList('updatedAt', 18),
      fetchTop('top-week').catch(() => []),
      fetchTop('top-month').catch(() => []),
      fetchTop('all').catch(() => []),
    ])
    const topIds = Array.from(new Set([...topWeek, ...topMonth, ...topAll].map((item: { id: string }) => item.id)))
    const stats = await fetchStatistics(topIds)
    const withStats = (list: Array<ReturnType<typeof normalizeManga>>) => list.map((item) => ({ ...item, follows: stats.get(item.id)?.follows ?? null, rating: stats.get(item.id)?.rating ?? null }))
    return NextResponse.json({
      manga: recommended,
      sections: { popularNew, recommended, latest, recentlyAdded, selfPublished: [], recentlyUpdated },
      top: { week: withStats(topWeek), month: withStats(topMonth), all: withStats(topAll) },
    }, {
      headers: publicCacheHeaders(300),
    })
  } catch (error) {
    console.error('[MangaDex API]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'KhÃ´ng láº¥y Ä‘Æ°á»£c dá»¯ liá»‡u MangaDex' }, { status: 502 })
  }
}


