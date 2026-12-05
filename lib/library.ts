'use client'

// Tủ truyện lưu trên máy người đọc (đợt 5B): lịch sử đọc, truyện theo dõi, chương đã đọc.
// Chỉ dùng localStorage, không gửi lên server, không cần đăng nhập. Đổi máy/trình duyệt là mất.
import { useSyncExternalStore } from 'react'

export type HistoryEntry = {
  mangaId: string
  title: string
  cover: string | null
  chapter: string
  chapterTitle: string
  chapterUrl: string
  page: number // số trang đang xem, bắt đầu từ 1
  pageCount: number
  updatedAt: number
}
export type FollowEntry = { mangaId: string; title: string; cover: string | null; addedAt: number }
export type Library = {
  version: 1
  history: Record<string, HistoryEntry>
  follows: Record<string, FollowEntry>
  // Mỗi truyện: danh sách khóa chương đã mở ("id:<mã chương>" và "n:<số chương>").
  read: Record<string, string[]>
}

const KEY = 'readora-library-v1'
const CHANGE_EVENT = 'readora-library-change'
const MAX_HISTORY = 60
const MAX_READ_PER_MANGA = 3000
const EMPTY: Library = { version: 1, history: {}, follows: {}, read: {} }

let cachedRaw: string | null | undefined
let cachedValue: Library = EMPTY

function readLibrary(): Library {
  if (typeof window === 'undefined') return EMPTY
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(KEY)
  } catch {
    return cachedValue
  }
  // useSyncExternalStore cần cùng một object khi dữ liệu không đổi.
  if (raw === cachedRaw) return cachedValue
  cachedRaw = raw
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Library>) : null
    cachedValue = parsed && parsed.version === 1
      ? { version: 1, history: parsed.history ?? {}, follows: parsed.follows ?? {}, read: parsed.read ?? {} }
      : EMPTY
  } catch {
    cachedValue = EMPTY
  }
  return cachedValue
}

function writeLibrary(update: (current: Library) => Library) {
  const next = update(readLibrary())
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Hết dung lượng hoặc chế độ riêng tư: bỏ qua, đọc truyện vẫn bình thường.
    return
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === KEY) onChange() }
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener('storage', onStorage) // tab khác đổi dữ liệu
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

// Trên server và lần vẽ đầu luôn là tủ rỗng, sau đó mới đọc máy người dùng (tránh lệch hydration).
export const useLibrary = () => useSyncExternalStore(subscribe, readLibrary, () => EMPTY)

export const chapterKeys = (chapterId?: string | null, chapterNumber?: string | null) =>
  [chapterId ? `id:${chapterId}` : '', chapterNumber ? `n:${chapterNumber}` : ''].filter(Boolean)

export function recordReading(entry: Omit<HistoryEntry, 'updatedAt'>, chapterId?: string | null) {
  if (!entry.mangaId) return
  writeLibrary((library) => {
    const history = { ...library.history, [entry.mangaId]: { ...entry, updatedAt: Date.now() } }
    const ids = Object.keys(history)
    if (ids.length > MAX_HISTORY) {
      ids.sort((a, b) => history[a].updatedAt - history[b].updatedAt)
      for (const id of ids.slice(0, ids.length - MAX_HISTORY)) delete history[id]
    }
    const previous = library.read[entry.mangaId] ?? []
    const keys = chapterKeys(chapterId, entry.chapter).filter((key) => !previous.includes(key))
    const read = keys.length
      ? { ...library.read, [entry.mangaId]: [...previous, ...keys].slice(-MAX_READ_PER_MANGA) }
      : library.read
    return { ...library, history, read }
  })
}

export function setFollow(manga: { mangaId: string; title: string; cover: string | null }, follow: boolean) {
  writeLibrary((library) => {
    const follows = { ...library.follows }
    if (follow) follows[manga.mangaId] = { ...manga, addedAt: Date.now() }
    else delete follows[manga.mangaId]
    return { ...library, follows }
  })
}

export function removeHistory(mangaId: string) {
  writeLibrary((library) => {
    const history = { ...library.history }
    delete history[mangaId]
    return { ...library, history }
  })
}

// Xóa toàn bộ lịch sử + đánh dấu đã đọc; giữ danh sách theo dõi.
export function clearHistory() {
  writeLibrary((library) => ({ ...library, history: {}, read: {} }))
}

// Link mở lại đúng chương + trang đang đọc.
export function resumeHref(entry: HistoryEntry) {
  const params = new URLSearchParams({
    reader: '1',
    manga: entry.mangaId,
    chapter: entry.chapter,
    title: entry.chapterTitle,
    url: entry.chapterUrl,
  })
  if (entry.page > 1) params.set('page', String(entry.page))
  return `/?${params}`
}
