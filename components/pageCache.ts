// Phía trình duyệt của cache cả trang (đợt 4B): hỏi /api/page-cache trước khi chạy Lens,
// lưu kết quả sau khi dịch xong. Lỗi mạng/kho thì coi như chưa có cache, đọc như bình thường.
import { PAGE_CACHE_VERSION, pageIdentityFromImageUrl, type CachedOverlay, type CachedPage } from '@/lib/pageCacheKey'
import type { TranslationOverlay } from '@/components/types'
import { seriesDialogueVersion } from '@/lib/seriesDialogue'

const LOOKUP_TIMEOUT_MS = 2500

export const isPageCacheable = (imageUrl: string) => pageIdentityFromImageUrl(imageUrl) !== null

// Đợt 13: bản sao trong bộ nhớ trình duyệt (tối đa 300 trang). Trang dịch trước của chương kế tiếp
// nằm ở đây, nên chuyển chương là có bản dịch ngay, kể cả khi máy chủ không có Redis.
const MEMORY_LIMIT = 300
const memoryPages = new Map<string, CachedPage>()
const memoryKey = (imageUrl: string, target: string, series?: string) => {
  const identity = pageIdentityFromImageUrl(imageUrl)
  return identity ? [PAGE_CACHE_VERSION, identity, target, series ?? '', seriesDialogueVersion(series)].join('|') : null
}

export async function loadCachedPage(imageUrl: string, target: string, series?: string): Promise<CachedPage | null> {
  const key = memoryKey(imageUrl, target, series)
  const remembered = key ? memoryPages.get(key) : undefined
  if (remembered) return remembered
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)
  try {
    const params = new URLSearchParams({ image: imageUrl, target, v: PAGE_CACHE_VERSION, dialogue: seriesDialogueVersion(series) })
    if (series) params.set('series', series)
    const response = await fetch(`/api/page-cache?${params}`, { signal: controller.signal })
    if (!response.ok) return null
    const data = (await response.json()) as { hit?: boolean; page?: CachedPage }
    const page = data.hit && data.page && Array.isArray(data.page.overlays) ? data.page : null
    if (page && key) rememberPage(key, page)
    return page
  } catch {
    return null
  } finally {
    window.clearTimeout(timeout)
  }
}

const rememberPage = (key: string, page: CachedPage) => {
  memoryPages.delete(key)
  memoryPages.set(key, page)
  if (memoryPages.size > MEMORY_LIMIT) memoryPages.delete(memoryPages.keys().next().value as string)
}

const round = (value: number) => Math.round(value * 10) / 10

export function saveCachedPage(
  imageUrl: string,
  target: string,
  size: { width: number; height: number },
  overlays: TranslationOverlay[],
  series?: string,
  signed: Array<{ t: string; s: string }> = [],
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
  const key = memoryKey(imageUrl, target, series)
  if (key) rememberPage(key, payload)
  // keepalive: vẫn gửi được nếu người đọc chuyển chương ngay sau khi trang dịch xong.
  void fetch('/api/page-cache', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ image: imageUrl, target, v: PAGE_CACHE_VERSION, series, dialogue: seriesDialogueVersion(series), signed, ...payload }),
    keepalive: true,
  }).catch(() => undefined)
}
