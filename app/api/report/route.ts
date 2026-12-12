import { NextRequest, NextResponse } from 'next/server'
import { isSharedStoreEnabled, runPipeline } from '@/lib/sharedStore'

// Đợt 6D: người đọc báo lỗi chương (thiếu ảnh, dịch sai...).
// Lưu vào Redis dùng chung, danh sách `rp:v1` (mới nhất đứng đầu, giữ 1000 báo cáo, 180 ngày).
// Xem trong Upstash: LRANGE rp:v1 0 49. Không lưu IP hay thông tin người dùng.
// Không có Redis (máy local) thì chỉ ghi ra log máy chủ.

export const runtime = 'nodejs'

const KINDS = ['missing-images', 'wrong-translation', 'wrong-order', 'other'] as const
const REPORT_KEY = 'rp:v1'
const MAX_REPORTS = 1000
const TTL_SECONDS = 180 * 24 * 60 * 60

// Giới hạn thô theo IP trong bộ nhớ của từng máy chủ: 5 báo cáo / 10 phút (chặn bấm liên tục, không chặn được spam có chủ đích).
const WINDOW_MS = 10 * 60 * 1000
const MAX_PER_WINDOW = 5
const recent = new Map<string, number[]>()

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Dữ liệu báo lỗi không hợp lệ' }, { status: 400 })
  }

  const kind = KINDS.find((item) => item === body.kind)
  const chapterUrl = text(body.chapterUrl, 500)
  if (!kind || !chapterUrl) return NextResponse.json({ error: 'Thiếu loại lỗi hoặc địa chỉ chương' }, { status: 400 })

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
  const now = Date.now()
  const times = (recent.get(ip) ?? []).filter((time) => now - time < WINDOW_MS)
  if (times.length >= MAX_PER_WINDOW) return NextResponse.json({ error: 'Bạn vừa gửi nhiều báo lỗi, thử lại sau ít phút.' }, { status: 429 })
  times.push(now)
  recent.set(ip, times)
  if (recent.size > 5000) recent.clear()

  const report = {
    kind,
    note: text(body.note, 500),
    mangaId: text(body.mangaId, 120),
    mangaTitle: text(body.mangaTitle, 200),
    chapter: text(body.chapter, 40),
    chapterUrl,
    page: typeof body.page === 'number' && Number.isFinite(body.page) ? Math.max(0, Math.round(body.page)) : null,
    layout: body.layout === 'page' ? 'page' : 'strip',
    at: new Date(now).toISOString(),
  }

  console.log('[Readora báo lỗi]', JSON.stringify(report))
  if (!isSharedStoreEnabled()) return NextResponse.json({ ok: true, stored: false })

  const items = await runPipeline([
    ['LPUSH', REPORT_KEY, JSON.stringify(report)],
    ['LTRIM', REPORT_KEY, 0, MAX_REPORTS - 1],
    ['EXPIRE', REPORT_KEY, TTL_SECONDS],
  ])
  return NextResponse.json({ ok: true, stored: items !== null && !items[0]?.error })
}
