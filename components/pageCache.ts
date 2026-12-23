// Phía trình duyệt của cache cả trang (đợt 4B): hỏi /api/page-cache trước khi chạy Lens,
// lưu kết quả sau khi dịch xong. Lỗi mạng/kho thì coi như chưa có cache, đọc như bình thường.
import { PAGE_CACHE_VERSION, pageIdentityFromImageUrl, type CachedOverlay, type CachedPage } from '@/lib/pageCacheKey'
import type { TranslationOverlay } from '@/components/types'
import { seriesDialogueVersion } from '@/lib/seriesDialogue'

const LOOKUP_TIMEOUT_MS = 2500

export const isPageCacheable = (imageUrl: string) => pageIdentityFromImageUrl(imageUrl) !== null

export async function loadCachedPage(imageUrl: string, target: string, series?: string): Promise<CachedPage | null> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)
  try {
    const params = new URLSearchParams({ image: imageUrl, target, v: PAGE_CACHE_VERSION, dialogue: seriesDialogueVersion(series) })
    if (series) params.set('series', series)
    const response = await fetch(`/api/page-cache?${params}`, { signal: controller.signal })
    if (!response.ok) return null
    const data = (await response.json()) as { hit?: boolean; page?: CachedPage }
    return data.hit && data.page && Array.isArray(data.page.overlays) ? data.page : null
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
  }
}

const round = (value: number) => Math.round(value * 10) / 10

export function saveCachedPage(
  imageUrl: string,
  target: string,
  size: { width: number; height: number },
  overlays: TranslationOverlay[],
  series?: string,
) {
  const payload: CachedPage = {
    width: size.width,
    height: size.height,
    overlays: overlays.map((overlay): CachedOverlay => ({
      x: round(overlay.x),
      y: round(overlay.y),
      width: round(overlay.width),
      height: round(overlay.height),
      ocrText: overlay.ocrText,
      translatedText: overlay.translatedText,
      opaqueBackground: overlay.opaqueBackground,
      backgroundTone: overlay.backgroundTone,
      textBox: overlay.textBox,
      textBoxes: overlay.textBoxes,
      ...(overlay.splitGroup ? { splitGroup: overlay.splitGroup } : {}),
    })),
  }
  // keepalive: vẫn gửi được nếu người đọc chuyển chương ngay sau khi trang dịch xong.
  void fetch('/api/page-cache', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: imageUrl, target, v: PAGE_CACHE_VERSION, series, dialogue: seriesDialogueVersion(series), ...payload }),
    keepalive: true,
  }).catch(() => undefined)
}
