import { NextRequest, NextResponse } from 'next/server'
import { GENRES, genreBySlug } from '@/lib/genres'
import { GENERIC_TAG_FACTOR, GENERIC_TAG_IDS, decodeSeeds, scoreCandidate, tagSimilarity } from '@/lib/recommend'
import { cleanDescription, translateDescriptions, translateSearchQuery } from '@/lib/viDescriptions'
import { pickBaseline, readSnapshots, saveSnapshotOnce, trendingScore } from '@/lib/trending'
import { getMany, isSharedStoreEnabled, setMany } from '@/lib/sharedStore'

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
    originalLanguage: item.attributes?.originalLanguage || null,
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

type NormalizedManga = ReturnType<typeof normalizeManga>
// Bản ghi truyện thô của MangaDex (chỉ các trường Đợt 11 dùng tới).
type MangaDexItem = { id: string; attributes?: { createdAt?: string; description?: Record<string, string> } & Record<string, unknown> }
const homeCard = (item: Pick<NormalizedManga, 'id' | 'title' | 'cover' | 'status' | 'year' | 'tags'> & { follows?: number | null; rating?: number | null }) => ({
  id: item.id,
  title: item.title,
  description: '',
  cover: item.cover,
  status: item.status,
  year: item.year,
  tags: item.tags.slice(0, 2),
  follows: item.follows,
  rating: item.rating,
})

const fetchJson = async (url: string, timeout = 20_000) => {
  const response = await fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(timeout) })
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
  // MangaDex xếp "đánh giá" theo điểm Bayes và trả cả điểm Bayes ở đây: dùng điểm đó (Đợt 11D đã đối chiếu).
  for (let start = 0; start < ids.length; start += 100) {
    const search = new URLSearchParams()
    ids.slice(start, start + 100).forEach((id) => search.append('manga[]', id))
    try {
      const response = await fetchJsonWithRetry(`${API}/statistics/manga?${search}`)
      for (const [id, value] of Object.entries<{ follows?: number; rating?: { average?: number | null; bayesian?: number | null } }>(response.statistics || {})) {
        const rating = value?.rating?.bayesian ?? value?.rating?.average
        stats.set(id, { follows: typeof value?.follows === 'number' ? value.follows : null, rating: typeof rating === 'number' ? Math.round(rating * 100) / 100 : null })
      }
    } catch (error) {
      console.warn('[MangaDex API] không lấy được thống kê:', error instanceof Error ? error.message : error)
    }
  }
  return stats
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams
    const action = params.get('action') || 'home'

    // Đợt 11A/11B: phần bổ sung cho khung "Truyện mới nổi bật", gọi sau khi trang chủ đã hiện:
    // mô tả tiếng Việt (Google, nhớ 30 ngày trong Redis) + lượt theo dõi và điểm.
    if (action === 'hero-extra') {
      const ids = [...new Set((params.get('ids') || '').split(',').filter((id) => /^[0-9a-f-]{36}$/i.test(id)))].slice(0, 12)
      if (ids.length === 0) return NextResponse.json({ descriptions: {}, stats: {} })
      const search = new URLSearchParams({ limit: String(ids.length) })
      ids.forEach((id) => search.append('ids[]', id))
      ;['safe', 'suggestive', 'erotica', 'pornographic'].forEach((rating) => search.append('contentRating[]', rating))
      const [listResponse, stats] = await Promise.all([
        fetchJsonWithRetry(`${API}/manga?${search}`),
        fetchStatistics(ids),
      ])
      const sources = ((listResponse.data || []) as MangaDexItem[]).map((item) => ({ id: item.id, text: cleanDescription(descriptionOf(item.attributes)) }))
      const descriptions = await translateDescriptions(sources)
      const complete = Object.keys(descriptions).length === sources.filter((item: { text: string }) => item.text).length
      return NextResponse.json({ descriptions, stats: Object.fromEntries(stats) }, {
        // Thiếu bản dịch (Google lỗi) thì CDN chỉ giữ ngắn để lần sau dịch bù.
        headers: publicCacheHeaders(complete ? 3600 : 60),
      })
    }

    // Đợt 12A: mô tả tiếng Việt cho trang chi tiết (tối đa ~1500 ký tự, giữ đoạn), tải sau khi trang hiện.
    if (action === 'vi-description') {
      const id = params.get('id') || ''
      if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Thiếu manga id' }, { status: 400 })
      const response = await fetchJsonWithRetry(`${API}/manga/${encodeURIComponent(id)}`)
      const raw = response.data?.attributes?.description || {}
      const source = typeof raw.en === 'string' ? raw.en : (Object.values(raw)[0] as string | undefined) || ''
      const text = cleanDescription(source, 1500, true)
      const translated = text ? (await translateDescriptions([{ id, text }]))[id] ?? null : null
      return NextResponse.json({ description: translated }, { headers: publicCacheHeaders(translated || !text ? 86_400 : 60) })
    }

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
      // Đợt 10E: tên khác (en, ja-ro) để trình đọc giữ nguyên dòng tên truyện in trên trang.
      const altTitles = Array.from(new Set([
        ...Object.values(mangaResponse.data?.attributes?.title || {}),
        ...(mangaResponse.data?.attributes?.altTitles || []).flatMap((entry: Record<string, string>) => [entry.en, entry['ja-ro']]),
      ].filter((value): value is string => typeof value === 'string' && value.length > 2))).slice(0, 12)
      return NextResponse.json({ manga: { ...manga, altTitles, follows: stats?.follows ?? null, rating: stats?.rating ?? null }, chapters, chapterCount: chapters.length }, { headers: publicCacheHeaders(300) })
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
    const fetchPagedList = async (order: string, page: number, limit = 24, includeAllContentRatings = false, originalLanguages: string[] = [], extra: Array<[string, string]> = [], title = query) => {
      const search = new URLSearchParams({ limit: String(limit), offset: String(page * limit), 'includes[]': 'cover_art' })
      originalLanguages.forEach((language) => search.append('originalLanguage[]', language))
      extra.forEach(([key, value]) => search.append(key, value))
      search.set(`order[${order}]`, 'desc')
      if (!includeAllContentRatings) {
        search.append('contentRating[]', 'safe')
        search.append('contentRating[]', 'suggestive')
      }
      search.set('hasAvailableChapters', 'true')
      if (title) search.set('title', title)
      const response = await fetchJsonWithRetry(`${API}/manga?${search}`)
      const manga = (response.data || []).map((item: any) => normalizeManga(item))
      return { manga, total: typeof response.total === 'number' && response.total > 0 ? response.total : null, hasNextPage: manga.length === limit }
    }
    // Đợt 11C: ứng viên = 100 truyện nhiều theo dõi có chương mới 30 ngày + 50 truyện mới 60 ngày.
    // Kết quả giữ 1 giờ trong Redis (tr:v1:list) để mỗi giờ chỉ gọi MangaDex vài lần.
    const risingTitles = async (): Promise<Array<NormalizedManga & { follows: number; gainedPerDay: number }> | null> => {
      // Không có Redis thì không có ảnh chụp: dùng ngay cách xếp cũ, không gọi MangaDex thừa.
      if (!isSharedStoreEnabled()) return null
      const cached = (await getMany(['tr:v1:list']))?.[0]
      if (cached) {
        try { return JSON.parse(cached) } catch { /* tính lại */ }
      }
      const now = Date.now()
      const snapshots = await readSnapshots(now)
      const baseline = pickBaseline(snapshots, now)
      const today = new Date(now).toISOString().slice(0, 10)
      const hasToday = snapshots.some((snapshot) => new Date(snapshot.at).toISOString().slice(0, 10) === today)
      // Ngày đầu: đã chụp hôm nay mà chưa có mốc đủ cũ thì chưa xếp được, khỏi gọi MangaDex.
      if (!baseline && hasToday) return null
      const fetchRaw = async (extra: Array<[string, string]>, limit: number) => {
        const search = new URLSearchParams({ limit: String(limit), offset: '0', 'includes[]': 'cover_art', 'order[followedCount]': 'desc', hasAvailableChapters: 'true' })
        search.append('contentRating[]', 'safe')
        search.append('contentRating[]', 'suggestive')
        extra.forEach(([key, value]) => search.append(key, value))
        return ((await fetchJsonWithRetry(`${API}/manga?${search}`)).data || []) as MangaDexItem[]
      }
      const pools = await Promise.all([
        fetchRaw(rankingFilter('top-month'), 100),
        fetchRaw([['createdAtSince', sinceDays(60)]], 50),
      ])
      const byId = new Map<string, MangaDexItem>()
      for (const item of pools.flat()) if (!byId.has(item.id)) byId.set(item.id, item)
      const stats = await fetchStatistics([...byId.keys()])
      const follows: Record<string, number> = {}
      for (const [id, value] of stats) if (typeof value.follows === 'number') follows[id] = value.follows
      if (Object.keys(follows).length < byId.size * 0.8) return null
      if (!hasToday) await saveSnapshotOnce(now, follows)
      if (!baseline) return null
      const elapsedMs = now - baseline.at
      const ranked = [...byId.values()]
        .filter((item) => typeof follows[item.id] === 'number' && typeof baseline.follows[item.id] === 'number')
        .map((item) => {
          const score = trendingScore({ followsNow: follows[item.id], followsBefore: baseline.follows[item.id], elapsedMs, createdAt: item.attributes?.createdAt ?? null, now })
          return { item, score, gainedPerDay: Math.round((follows[item.id] - baseline.follows[item.id]) / (elapsedMs / 86_400_000)) }
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 40)
        .map(({ item, gainedPerDay }) => ({ ...normalizeManga(item), follows: follows[item.id], gainedPerDay }))
      if (ranked.length < 10) return null
      await setMany([{ key: 'tr:v1:list', value: JSON.stringify(ranked) }], 3600)
      return ranked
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
      // Đợt 12D: từ khóa tiếng Việt có dấu → dịch sang tiếng Anh, tìm theo bản dịch (chính) và từ gốc
      // (bắt tên tiếng Việt có sẵn trên MangaDex); trang đầu đặt kết quả khớp từ gốc lên trước.
      const translatedQuery = query ? await translateSearchQuery(query) : null
      const safePage = Math.min(page, maxPage)
      // MangaDex cần mọi từ có trong tên: bỏ từ nối của bản dịch máy ("reincarnated into slime" → 0 kết quả,
      // "reincarnated slime" → "That Time I Got Reincarnated as a Slime").
      const STOP = new Set(['a', 'an', 'the', 'of', 'to', 'into', 'in', 'on', 'at', 'as', 'for', 'with', 'and', 'is', 'are', 'be', 'becomes', 'become', 'became'])
      const keywords = translatedQuery?.split(/\s+/u).filter((word) => !STOP.has(word.toLowerCase())).join(' ') || translatedQuery
      const [result, originalHits] = await Promise.all([
        fetchPagedList(order, safePage, pageSize, true, origins, extra, keywords || query),
        translatedQuery && safePage === 0
          ? fetchPagedList(order, 0, 6, true, origins, extra, query).catch(() => ({ manga: [], total: 0, hasNextPage: false }))
          : Promise.resolve(null),
      ])
      // MangaDex tìm gần đúng nên từ gốc tiếng Việt hay khớp bừa ("thợ rèn" → "Renako"): chỉ giữ truyện
      // có tên chứa đủ các từ của từ khóa (bỏ dấu khi so).
      const fold = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/giu, 'd').toLowerCase()
      const queryWords = fold(query).split(/\s+/u).filter(Boolean)
      const exact = (originalHits?.manga ?? []).filter((item: { title: string }) => queryWords.every((word) => fold(item.title).includes(word)))
      if (exact.length) {
        const seen = new Set(exact.map((item: { id: string }) => item.id))
        result.manga = [...exact, ...result.manga.filter((item: { id: string }) => !seen.has(item.id))]
        result.total = (result.total ?? 0) + exact.length
      }
      const pageCount = result.total ? Math.min(maxPage + 1, Math.max(1, Math.ceil(result.total / pageSize))) : 0
      return NextResponse.json({ ...result, query, translatedQuery, sort, page, pageSize, pageCount }, { headers: publicCacheHeaders(300) })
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
    // Đợt 6E: đề xuất theo gu. seeds = "mãTruyện:trọngSố,..." lấy từ tủ truyện trên máy (lib/recommend.ts).
    // 1) Đọc thẻ (thể loại + chủ đề) của các truyện hạt giống, cộng trọng số → "gu" (thẻ phổ biến bị giảm trọng số).
    // 2) Lấy ứng viên từ MangaDex: có 2 thẻ gu mạnh nhất (AND) và có ít nhất một trong 4 thẻ đầu (OR), xếp theo lượt theo dõi.
    // 3) Chấm điểm (độ khớp gu + cùng nước gốc + độ phổ biến), bỏ truyện đã có trong tủ,
    //    chọn lần lượt và giảm điểm truyện quá giống truyện vừa chọn để danh sách đa dạng.
    // Không có hạt giống → "Đang thịnh hành": theo dõi nhiều nhất trong các truyện có chương mới 30 ngày qua.
    if (action === 'recommend') {
      const seeds = decodeSeeds(params.get('seeds') || '').sort((a, b) => b.weight - a.weight).slice(0, 30)
      const excludeIds = new Set([...seeds.map((seed) => seed.id), ...(params.get('exclude') || '').split(',').filter((id) => /^[0-9a-f-]{36}$/i.test(id))])
      const limit = Math.min(24, Math.max(6, Number.parseInt(params.get('limit') || '15', 10) || 15))
      const trending = async () => {
        const rising = await risingTitles().catch((error) => {
          console.warn('[thịnh hành] lỗi, dùng xếp theo lượt theo dõi:', error instanceof Error ? error.message : error)
          return null
        })
        if (rising) return { basis: 'growth' as const, manga: rising.filter((item) => !excludeIds.has(item.id)).slice(0, limit) }
        const result = await fetchPagedList('followedCount', 0, 40, false, [], rankingFilter('top-month'))
        return { basis: 'follows' as const, manga: result.manga.filter((item: { id: string }) => !excludeIds.has(item.id)).slice(0, limit) }
      }
      if (seeds.length === 0) {
        return NextResponse.json({ mode: 'trending', ...(await trending()) }, { headers: publicCacheHeaders(600) })
      }

      const seedSearch = new URLSearchParams({ limit: String(seeds.length) })
      seeds.forEach((seed) => seedSearch.append('ids[]', seed.id))
      ;['safe', 'suggestive', 'erotica'].forEach((rating) => seedSearch.append('contentRating[]', rating))
      const seedResponse = await fetchJsonWithRetry(`${API}/manga?${seedSearch}`)
      const weightById = new Map(seeds.map((seed) => [seed.id, seed.weight]))
      const taste = new Map<string, number>()
      const languageWeight = new Map<string, number>()
      const seedTags = new Map<string, { title: string; tags: string[] }>()
      for (const item of seedResponse.data || []) {
        const weight = weightById.get(item.id) ?? 0
        const tags = (item.attributes?.tags || [])
          .filter((tag: { attributes?: { group?: string } }) => tag.attributes?.group === 'genre' || tag.attributes?.group === 'theme')
          .map((tag: { id: string }) => tag.id)
        seedTags.set(item.id, { title: titleOf(item.attributes), tags })
        for (const tagId of tags) taste.set(tagId, (taste.get(tagId) ?? 0) + weight * (GENERIC_TAG_IDS.has(tagId) ? GENERIC_TAG_FACTOR : 1))
        const language = item.attributes?.originalLanguage
        if (language) languageWeight.set(language, (languageWeight.get(language) ?? 0) + weight)
      }
      const topTags = [...taste.entries()].sort((a, b) => b[1] - a[1]).map(([tagId]) => tagId)
      if (topTags.length === 0) {
        return NextResponse.json({ mode: 'trending', ...(await trending()) }, { headers: publicCacheHeaders(600) })
      }
      const favouriteLanguage = [...languageWeight.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
      const tasteTotal = topTags.slice(0, 6).reduce((sum, tagId) => sum + (taste.get(tagId) ?? 0), 0)

      const strong: Array<[string, string]> = topTags.slice(0, 2).map((tagId) => ['includedTags[]', tagId])
      const broad: Array<[string, string]> = [...topTags.slice(0, 4).map((tagId): [string, string] => ['includedTags[]', tagId]), ['includedTagsMode', 'OR']]
      const pools = await Promise.all([
        fetchPagedList('followedCount', 0, 60, false, [], strong).catch(() => ({ manga: [] })),
        fetchPagedList('followedCount', 0, 60, false, [], broad).catch(() => ({ manga: [] })),
      ])
      const candidates = new Map<string, { item: ReturnType<typeof normalizeManga>; rank: number; size: number }>()
      for (const pool of pools) {
        pool.manga.forEach((item: ReturnType<typeof normalizeManga>, rank: number) => {
          if (excludeIds.has(item.id)) return
          const current = candidates.get(item.id)
          if (!current || rank / pool.manga.length < current.rank / current.size) candidates.set(item.id, { item, rank, size: pool.manga.length })
        })
      }
      const scored = [...candidates.values()].map(({ item, rank, size }) => ({
        item,
        score: scoreCandidate({ tagIds: item.tagIds, originalLanguage: item.originalLanguage, popularityRank: rank, poolSize: size }, taste, tasteTotal, favouriteLanguage),
      }))
      const picked: Array<{ item: ReturnType<typeof normalizeManga>; score: number }> = []
      while (picked.length < limit && scored.length > 0) {
        scored.sort((a, b) => b.score - a.score)
        const next = scored.shift()!
        picked.push(next)
        for (const other of scored) if (tagSimilarity(other.item.tagIds, next.item.tagIds) > 0.6) other.score *= 0.85
      }
      // Lý do hiển thị: truyện trong tủ giống nhất, kèm 2 thể loại chung có tên tiếng Việt.
      const viName = (tagId: string) => GENRES.find((genre) => genre.tagId === tagId)?.name
      const manga = picked.map(({ item, score }) => {
        let because: { title: string; similarity: number } | null = null
        for (const [, seed] of seedTags) {
          const similarity = tagSimilarity(item.tagIds, seed.tags)
          if (!because || similarity > because.similarity) because = { title: seed.title, similarity }
        }
        const sharedNames = topTags.filter((tagId) => item.tagIds.includes(tagId)).map(viName).filter(Boolean).slice(0, 2)
        return { ...item, score: Math.round(score * 1000) / 1000, reason: because && because.similarity >= 0.25 ? `Giống “${because.title}”` : sharedNames.length ? `Hợp gu: ${sharedNames.join(' · ')}` : null }
      })
      return NextResponse.json({
        mode: 'personal',
        taste: topTags.slice(0, 5).map((tagId) => viName(tagId)).filter(Boolean),
        manga,
      }, { headers: { 'Cache-Control': 'private, max-age=600' } })
    }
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
      if (action !== 'home-primary') search.append('includes[]', 'scanlation_group')
      search.append('contentRating[]', 'safe')
      search.append('contentRating[]', 'suggestive')
      const response = action === 'home-primary'
        ? await fetchJson(`${API}/chapter?${search}`, 5_000)
        : await fetchJsonWithRetry(`${API}/chapter?${search}`)
      const includedById = new Map<string, any>((response.included || []).map((item: any) => [item.id, item] as [string, any]))
      const latestByManga = new Map<string, any>()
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

      if (action === 'home-primary') {
        const ids = [...latestByManga.keys()].slice(0, 15)
        const search = new URLSearchParams({ limit: String(ids.length), 'includes[]': 'cover_art' })
        ids.forEach((id) => search.append('ids[]', id))
        const coverByManga = new Map<string, any>()
        let coversAvailable = true
        if (ids.length > 0) {
          try {
            const result = await fetchJson(`${API}/manga?${search}`, 2_500)
            for (const manga of result.data || []) {
              const cover = manga.relationships?.find((relation: any) => relation.type === 'cover_art')
              if (cover) coverByManga.set(manga.id, cover)
            }
          } catch {
            coversAvailable = false
          }
        }
        const latest = ids.map((id) => {
          const item = normalizeLatestChapter(latestByManga.get(id), includedById, coverByManga)
          return {
            ...homeCard(item),
            chapterId: item.chapterId,
            chapter: item.chapter,
            chapterTitle: item.chapterTitle,
            publishedAt: item.publishedAt,
            language: item.language,
            recentChapters: recentByManga.get(id) ?? [],
          }
        })
        return { latest, coversAvailable }
      }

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
      const latest = Array.from(latestByManga.values())
        .map((chapter: any) => normalizeLatestChapter(chapter, includedById, coverByManga))
        .filter((item: any) => item.id)
        .map((item: ReturnType<typeof normalizeLatestChapter>) => ({ ...item, recentChapters: recentByManga.get(item.id) ?? [] }))
        .slice(0, 18)
      return { latest, coversAvailable: true }
    }
    const fetchPopularNewTitles = async (): Promise<NormalizedManga[]> => {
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
      const response = action === 'home-primary'
        ? await fetchJson(`${API}/manga?${search}`, 2_500)
        : await fetchJsonWithRetry(`${API}/manga?${search}`)
      const includedById = new Map<string, any>((response.included || []).map((item: any) => [item.id, item] as [string, any]))
      return (response.data || []).map((item: any) => normalizeManga(item, includedById, 512))
    }
    if (action === 'home-primary') {
      const [popularNew, updates] = await Promise.all([
        // Khung "Truyện mới nổi bật" cần mô tả + tác giả: chỉ 10 truyện, thêm vài KB.
        fetchPopularNewTitles().then((items) => items.map((item) => ({ ...homeCard(item), description: item.description.slice(0, 300), author: item.author, tags: item.tags.slice(0, 5) }))).catch(() => null),
        fetchLatestUpdates(),
      ])
      const complete = popularNew !== null && updates.coversAvailable
      // Đợt 17: cho CDN trả bản cũ tới 1 ngày trong lúc làm mới ngầm; trước đây quá 35 phút không ai vào
      // thì người kế tiếp phải chờ MangaDex ~4 s.
      return NextResponse.json({ popularNew, latest: updates.latest, complete }, {
        headers: complete ? { 'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=86400' } : { 'Cache-Control': 'no-store' },
      })
    }
    // Đợt 6B: cột Top trên trang chủ (10 truyện mỗi bảng, kèm lượt theo dõi).
    const fetchTop = async (category: 'top-week' | 'top-month' | 'all'): Promise<NormalizedManga[]> => {
      const result = await fetchPagedList('followedCount', 0, 10, false, [], category === 'all' ? [] : rankingFilter(category))
      return result.manga
    }
    const topWithStats = async (week: NormalizedManga[], month: NormalizedManga[], all: NormalizedManga[]) => {
      const ids = [...new Set([...week, ...month, ...all].map((item) => item.id as string))]
      const stats = await fetchStatistics(ids)
      const withStats = (list: typeof week) => list.map((item) => ({ ...item, follows: stats.get(item.id)?.follows ?? null, rating: stats.get(item.id)?.rating ?? null }))
      return { week: withStats(week), month: withStats(month), all: withStats(all) }
    }
    if (action === 'home-extra') {
      const [recommended, recentlyAdded, week, month, all] = await Promise.all([
        fetchList('followedCount', 15, undefined, true),
        fetchList('createdAt', 8),
        fetchTop('top-week').catch(() => []),
        fetchTop('top-month').catch(() => []),
        fetchTop('all').catch(() => []),
      ])
      const top = await topWithStats(week, month, all)
      return NextResponse.json({
        recommended: recommended.map(homeCard),
        recentlyAdded: recentlyAdded.map(homeCard),
        top: { week: top.week.map(homeCard), month: top.month.map(homeCard), all: top.all.map(homeCard) },
      }, { headers: publicCacheHeaders(300) })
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
    return NextResponse.json({
      manga: recommended,
      sections: { popularNew, recommended, latest: latest.latest, recentlyAdded, selfPublished: [], recentlyUpdated },
      top: await topWithStats(topWeek, topMonth, topAll),
    }, {
      headers: publicCacheHeaders(300),
    })
  } catch (error) {
    console.error('[MangaDex API]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'KhÃ´ng láº¥y Ä‘Æ°á»£c dá»¯ liá»‡u MangaDex' }, { status: 502 })
  }
}


