import { NextRequest, NextResponse } from 'next/server'

const RAWKUMA = 'https://rawkuma.net'
const browserHeaders = {
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
}

const decodeHtml = (value: string) => value
  .replace(/<br\s*\/?>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&quot;/gi, '"')
  .replace(/&#039;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
  .replace(/\s+/g, ' ')
  .trim()

const unescapeUrl = (value: string) => value.replace(/&amp;/g, '&').replace(/&#038;/g, '&')

const fetchRawkumaHtml = async (url: string) => {
  const response = await fetch(url, { headers: browserHeaders, cache: 'no-store', signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`Rawkuma tráº£ vá» ${response.status}`)
  return response.text()
}

const absoluteUrl = (value: string) => new URL(unescapeUrl(value), RAWKUMA).toString()

const parseSearchResults = (html: string) => {
  const results: Array<{ id: string; title: string; description: string; cover: string | null; tags: string[]; year: number | null; source: 'rawkuma' }> = []
  const seen = new Set<string>()
  const anchorPattern = /<a\s+([^>]*href=["'][^"']*\/manga\/[^"']+["'][^>]*)>([\s\S]*?)<\/a>/gi
  for (const match of html.matchAll(anchorPattern)) {
    const attributes = match[1]
    const href = attributes.match(/href=["']([^"']+)["']/i)?.[1]
    if (!href) continue
    const url = absoluteUrl(href)
    const slug = new URL(url).pathname.match(/\/manga\/([^/]+)\/?$/i)?.[1]
    if (!slug || seen.has(slug)) continue
    const content = match[2]
    const title = decodeHtml(content.match(/<(?:h2|h3)[^>]*>([\s\S]*?)<\/(?:h2|h3)>/i)?.[1] || content)
    if (!title || /^chapter\s/i.test(title)) continue
    const cover = content.match(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/i)?.[1]
    const description = decodeHtml(content.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] || '')
    seen.add(slug)
    results.push({ id: `rawkuma_${slug}`, title, description, cover: cover ? absoluteUrl(cover) : null, tags: [], year: null, source: 'rawkuma' })
    if (results.length >= 12) break
  }
  return results
}

const parseDetail = (slug: string, html: string) => {
  const title = decodeHtml(html.match(/<h1[^>]*itemprop=["']name["'][^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '') || slug
  const cover = html.match(/<img[^>]+class=["'][^"']*wp-post-image[^"']*["'][^>]+(?:src|data-src)=["']([^"']+)["']/i)?.[1]
    || html.match(/<img[^>]+(?:src|data-src)=["']([^"']+)["'][^>]+class=["'][^"']*wp-post-image[^"']*["']/i)?.[1]
  const summaryMatch = html.match(/Summary[\s\S]{0,1200}?<(?:p|div)[^>]*>([\s\S]*?)<\/(?:p|div)>/i)
  const description = decodeHtml(summaryMatch?.[1] || '')
  const tags = Array.from(html.matchAll(/href=["'][^"']*\/genre\/[^"']+["'][^>]*>([^<]+)</gi)).map((match) => decodeHtml(match[1])).filter(Boolean)
  const chapters: Array<{ id: string; chapter: string; title: string; volume: string | null; language: string | null; pages: number; url: string }> = []
  const seen = new Set<string>()
  const chapterPattern = /<a\s+([^>]*href=["'][^"']*\/manga\/[^"']+\/chapter-[^"']+["'][^>]*)>([\s\S]*?)<\/a>/gi
  for (const match of html.matchAll(chapterPattern)) {
    const href = match[1].match(/href=["']([^"']+)["']/i)?.[1]
    if (!href) continue
    const url = absoluteUrl(href)
    if (seen.has(url)) continue
    const chapter = decodeHtml(match[2]).match(/Chapter\s+([0-9]+(?:\.[0-9]+)?)/i)?.[1]
    if (!chapter) continue
    seen.add(url)
    chapters.push({ id: url, chapter, title: '', volume: null, language: null, pages: 0, url })
  }
  return {
    manga: { id: `rawkuma_${slug}`, title, description, cover: cover ? absoluteUrl(cover) : null, tags: Array.from(new Set(tags)), year: null, status: null, source: 'rawkuma', sourceUrl: `${RAWKUMA}/manga/${encodeURIComponent(slug)}/` },
    chapters,
    chapterCount: chapters.length,
  }
}

const fetchMangaDexSearch = async (query: string) => {
  try {
    const params = new URLSearchParams({ title: query, limit: '12', 'includes[]': 'cover_art', hasAvailableChapters: 'true' })
    const response = await fetch(`https://api.mangadex.org/manga?${params}`, {
      headers: { Accept: 'application/json', 'User-Agent': 'Readora/1.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) return []
    const data = await response.json() as { data?: any[] }
    return (data.data || []).map((item) => {
    const attributes = item.attributes || {}
    const cover = item.relationships?.find((relation: any) => relation.type === 'cover_art')
    const title = attributes.title?.en || attributes.altTitles?.find((value: any) => value.en)?.en || Object.values(attributes.title || {})[0] || 'ChÆ°a cÃ³ tiÃªu Ä‘á»'
    const description = attributes.description?.en || Object.values(attributes.description || {})[0] || 'ChÆ°a cÃ³ mÃ´ táº£.'
    return {
      id: item.id,
      title,
      description,
      cover: cover?.attributes?.fileName ? `/api/image-proxy?url=${encodeURIComponent(`https://uploads.mangadex.org/covers/${item.id}/${cover.attributes.fileName}.512.jpg`)}` : null,
      tags: (attributes.tags || []).map((tag: any) => tag.attributes?.name?.en || Object.values(tag.attributes?.name || {})[0]).filter(Boolean),
      year: attributes.year || null,
      source: 'mangadex' as const,
    }
    })
  } catch (error) {
    console.warn('[Rawkuma API] MangaDex search unavailable; falling back to Rawkuma', error)
    return []
  }
}

export async function GET(request: NextRequest) {
  try {
    const params = request.nextUrl.searchParams
    const action = params.get('action') || 'search'
    if (action === 'search') {
      const query = params.get('q')?.trim()
      if (!query) return NextResponse.json({ results: [] })
      const mangaDexResults = await fetchMangaDexSearch(query)
      if (mangaDexResults.length > 0) return NextResponse.json({ results: mangaDexResults, source: 'mangadex' })
      const homeHtml = await fetchRawkumaHtml(`${RAWKUMA}/`)
      const nonce = homeHtml.match(/admin-ajax\.php\?nonce=([^&"']+)/i)?.[1]
      if (!nonce) throw new Error('KhÃ´ng tÃ¬m tháº¥y endpoint tÃ¬m kiáº¿m Rawkuma')
      const response = await fetch(`${RAWKUMA}/wp-admin/admin-ajax.php?nonce=${encodeURIComponent(nonce)}&action=search`, {
        method: 'POST', headers: { ...browserHeaders, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Origin: RAWKUMA, Referer: `${RAWKUMA}/` },
        body: new URLSearchParams({ query }), cache: 'no-store', signal: AbortSignal.timeout(30_000),
      })
      if (!response.ok) throw new Error(`Rawkuma search tráº£ vá» ${response.status}`)
      return NextResponse.json({ results: parseSearchResults(await response.text()), source: 'rawkuma' })
    }
    if (action === 'detail') {
      const slug = params.get('slug')?.trim()
      if (!slug || !/^[^/]+$/.test(slug)) return NextResponse.json({ error: 'Slug Rawkuma khÃ´ng há»£p lá»‡' }, { status: 400 })
      return NextResponse.json(parseDetail(slug, await fetchRawkumaHtml(`${RAWKUMA}/manga/${encodeURIComponent(slug)}/`)))
    }
    return NextResponse.json({ error: 'Action Rawkuma khÃ´ng há»£p lá»‡' }, { status: 400 })
  } catch (error) {
    console.error('[Rawkuma API]', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'KhÃ´ng láº¥y Ä‘Æ°á»£c dá»¯ liá»‡u Rawkuma' }, { status: 502 })
  }
}


