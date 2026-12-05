import { NextRequest, NextResponse } from 'next/server'

const ALLOWED_HOSTS = new Set([
  'uploads.mangadex.org',
  'cdn.rawkuma.com',
  'rawkuma.net',
  'www.rawkuma.net',
])

// Máy chủ MangaDex@Home (baseUrl do /at-home/server trả về) có dạng *.mangadex.network.
const ALLOWED_HOST_SUFFIXES = ['.mangadex.network']

const isAllowedHost = (hostname: string) =>
  ALLOWED_HOSTS.has(hostname) || ALLOWED_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))

const isMangaDexHost = (hostname: string) =>
  hostname === 'uploads.mangadex.org' || hostname.endsWith('.mangadex.network')

// Ảnh chương MangaDex (/data/<hash>/<file>) và ảnh bìa (/covers/<id>/<file>) không bao giờ
// đổi nội dung theo cùng một đường dẫn, nên cache rất lâu được.
const isImmutableMangaDexImage = (url: URL) =>
  isMangaDexHost(url.hostname) && /\/(?:data|data-saver|covers)\//.test(url.pathname)

export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get('url')
  if (!rawUrl) return NextResponse.json({ error: 'Thiếu URL ảnh.' }, { status: 400 })

  let imageUrl: URL
  try {
    imageUrl = new URL(rawUrl)
  } catch {
    return NextResponse.json({ error: 'URL ảnh không hợp lệ.' }, { status: 400 })
  }

  if (imageUrl.protocol !== 'https:' || !isAllowedHost(imageUrl.hostname)) {
    return NextResponse.json({ error: 'Nguồn ảnh không được phép.' }, { status: 403 })
  }

  const isChapterPage = /\/data(?:-saver)?\//.test(imageUrl.pathname)

  try {
    const response = await fetch(imageUrl, {
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'User-Agent': 'Readora/1.0',
        ...(isMangaDexHost(imageUrl.hostname) ? { Referer: 'https://mangadex.org/' } : {}),
      },
      // Ảnh trang truyện có thể vài MB: để CDN cache response, không nhét vào data cache của Next.
      cache: isChapterPage ? 'no-store' : 'force-cache',
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) return NextResponse.json({ error: `Nguồn ảnh trả về ${response.status}.` }, { status: 502 })

    const contentType = response.headers.get('content-type') || 'image/jpeg'
    if (!contentType.startsWith('image/')) {
      return NextResponse.json({ error: 'Nguồn không trả về ảnh.' }, { status: 502 })
    }
    const data = await response.arrayBuffer()
    return new NextResponse(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': isImmutableMangaDexImage(imageUrl)
          ? 'public, max-age=2592000, s-maxage=31536000, immutable'
          : 'public, max-age=86400, stale-while-revalidate=604800',
      },
    })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Không tải được ảnh.' }, { status: 502 })
  }
}
