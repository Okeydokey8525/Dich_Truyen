'use client'

// Đợt 14: bảng tên riêng theo từng truyện. Người đọc đổi một tên (vd. "Lunalith" → "Lunalis") một lần,
// mọi trang của truyện đó hiển thị theo. Lưu trong localStorage của máy này, không gửi lên máy chủ
// (bảng chung cho mọi người cần kiểm duyệt). Chỉ đổi chữ khi hiển thị, nên cache trang và bộ nhớ dịch
// không đổi: xóa một dòng là bản dịch gốc hiện lại ngay.
import { useSyncExternalStore } from 'react'

export type NameEntry = { from: string; to: string }
type Store = { version: 1; series: Record<string, NameEntry[]> }

const KEY = 'readora-names-v1'
const CHANGE_EVENT = 'readora-names-change'
const MAX_ENTRIES = 200
const MAX_LENGTH = 60
const EMPTY: Store = { version: 1, series: {} }
const NO_ENTRIES: NameEntry[] = []

let cachedRaw: string | null | undefined
let cachedValue: Store = EMPTY

function readStore(): Store {
  if (typeof window === 'undefined') return EMPTY
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(KEY)
  } catch {
    return cachedValue
  }
  if (raw === cachedRaw) return cachedValue
  cachedRaw = raw
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Store>) : null
    cachedValue = parsed?.version === 1 && parsed.series && typeof parsed.series === 'object' ? { version: 1, series: parsed.series } : EMPTY
  } catch {
    cachedValue = EMPTY
  }
  return cachedValue
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === KEY) onChange() }
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener('storage', onStorage)
  }
}

export function useSeriesNames(series: string): NameEntry[] {
  const store = useSyncExternalStore(subscribe, readStore, () => EMPTY)
  return (series && store.series[series]) || NO_ENTRIES
}

const tidy = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, MAX_LENGTH)

export function setSeriesNames(series: string, entries: NameEntry[]) {
  if (!series) return
  const seen = new Set<string>()
  const clean = entries
    .map((entry) => ({ from: tidy(entry.from), to: tidy(entry.to) }))
    .filter((entry) => {
      const key = entry.from.toLowerCase()
      if (!entry.from || !entry.to || entry.from === entry.to || seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, MAX_ENTRIES)
  const current = readStore()
  const next: Store = { version: 1, series: { ...current.series } }
  if (clean.length) next.series[series] = clean
  else delete next.series[series]
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    return
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const startsUpper = (value: string) => /^\p{Lu}/u.test(value)

// Đổi theo từ trọn vẹn, không phân biệt hoa thường; nếu tên gốc viết hoa thì chỉ đổi chỗ cũng viết hoa
// (tên "Tim" không đổi chữ "tim" = trái tim). Tên dài đổi trước để "Joong Hyuk" không bị "Joong" chen vào.
export function applyNames(text: string, entries: NameEntry[]) {
  if (!text || entries.length === 0) return text
  let value = text
  for (const entry of [...entries].sort((a, b) => b.from.length - a.from.length)) {
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(entry.from)}(?![\\p{L}\\p{N}])`, 'giu')
    value = value.replace(pattern, (match) => (startsUpper(entry.from) && !startsUpper(match) ? match : entry.to))
  }
  return value
}

// Gợi ý: từ viết hoa chữ đầu (≥ 3 chữ cái Latin, không phải chữ IN HOA cả từ) có trong cả câu gốc lẫn bản dịch, tức là tên Google để nguyên.
const NOT_NAMES = new Set(['the', 'and', 'you', 'ok', 'okay', 'hey', 'huh', 'hmm', 'wow', 'yes', 'what', 'why', 'how', 'who', 'sir', 'mr', 'mrs', 'miss', 'lol'])
export function suggestNames(items: Array<{ ocrText?: string; translatedText?: string }>, known: NameEntry[], limit = 12) {
  const knownKeys = new Set(known.map((entry) => entry.from.toLowerCase()))
  const counts = new Map<string, { word: string; count: number }>()
  for (const item of items) {
    if (!item.ocrText || !item.translatedText) continue
    const source = new Set((item.ocrText.match(/\p{L}[\p{L}'’-]*/gu) ?? []).map((word) => word.toLowerCase()))
    for (const word of item.translatedText.match(/\p{Lu}[\p{L}'’-]*/gu) ?? []) {
      const clean = word.replace(/['’-]+$/u, '')
      const key = clean.toLowerCase()
      if (clean.length < 3 || clean === clean.toUpperCase() || !/^[a-z'’-]+$/.test(key) || NOT_NAMES.has(key) || knownKeys.has(key) || !source.has(key)) continue
      const current = counts.get(key)
      counts.set(key, { word: current?.word ?? clean, count: (current?.count ?? 0) + 1 })
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, limit).map((item) => item.word)
}
