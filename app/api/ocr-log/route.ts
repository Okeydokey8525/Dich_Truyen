import { NextRequest, NextResponse } from 'next/server'

export const runtime = 'nodejs'

export async function POST(request: NextRequest) {
  // Đợt 16: web thật không ghi log do người lạ gửi lên.
  if (process.env.NODE_ENV === 'production') return new NextResponse(null, { status: 204 })
  try {
    const payload = await request.json()

    console.log('[Readora OCR server log]', JSON.stringify(payload, null, 2))

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('[Readora OCR server log] failed:', error)
    return NextResponse.json({ error: 'Invalid OCR log payload' }, { status: 400 })
  }
}
