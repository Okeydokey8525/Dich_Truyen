import { NextRequest, NextResponse } from 'next/server'

const ALLOWED_HOSTS = new Set([
  'uploads.mangadex.org',
  'cdn.rawkuma.com',
  'rawkuma.net',
  'www.rawkuma.net',
])

export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get('url')
  if (!rawUrl) return NextResponse.json({ error: 'Thiáº¿u URL áº£nh.' }, { status: 400 })

  let imageUrl: URL
  try {
    imageUrl = new URL(rawUrl)
  } catch {
    return NextResponse.json({ error: 'URL áº£nh khÃ´ng há»£p lá»‡.' }, { status: 400 })
  }

  if (imageUrl.protocol !== 'https:' || !ALLOWED_HOSTS.has(imageUrl.hostname)) {
    return NextResponse.json({ error: 'Nguá»“n áº£nh khÃ´ng Ä‘Æ°á»£c phÃ©p.' }, { status: 403 })
  }

  try {
    const response = await fetch(imageUrl, {
      headers: {
        Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
        'User-Agent': 'Readora/1.0',
      },
      cache: 'force-cache',
      signal: AbortSignal.timeout(20_000),
    })
    if (!response.ok) return NextResponse.json({ error: `Nguá»“n áº£nh tráº£ vá» ${response.status}.` }, { status: 502 })

    const contentType = response.headers.get('content-type') || 'image/jpeg'
    const data = await response.arrayBuffer()
    return new NextResponse(data, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=604800',
      },
    })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'KhÃ´ng táº£i Ä‘Æ°á»£c áº£nh.' }, { status: 502 })
  }
}


