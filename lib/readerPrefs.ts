'use client'

// Tùy chọn đọc (đợt 5D): bề rộng trang, khoảng cách giữa các trang, màu nền, cỡ chữ và kiểu chữ bản dịch.
// Lưu trong localStorage của máy người đọc; chỉ áp dụng cho chế độ cuộn dọc.
import { useSyncExternalStore } from 'react'
import { COMIC_FONT_FAMILY, COMIC_FONT_WEIGHT } from '@/lib/readerFonts'

export type ReaderWidth = 'narrow' | 'normal' | 'wide' | 'full'
export type ReaderGap = 0 | 8 | 24
export type ReaderBackground = 'auto' | 'black' | 'gray' | 'white'
export type ReaderFont = 'comic' | 'sans' | 'serif'
export type ReaderPrefs = {
  width: ReaderWidth
  gap: ReaderGap
  background: ReaderBackground
  fontScale: number // 0.85 | 1 | 1.15 | 1.3
  font: ReaderFont
}

export const DEFAULT_READER_PREFS: ReaderPrefs = { width: 'normal', gap: 0, background: 'auto', fontScale: 1, font: 'comic' }

export const WIDTH_OPTIONS: { value: ReaderWidth; label: string; maxWidth: string }[] = [
  { value: 'narrow', label: 'Hẹp', maxWidth: '600px' },
  { value: 'normal', label: 'Vừa', maxWidth: '800px' },
  { value: 'wide', label: 'Rộng', maxWidth: '1000px' },
  { value: 'full', label: 'Tràn màn hình', maxWidth: '100%' },
]
export const GAP_OPTIONS: { value: ReaderGap; label: string }[] = [
  { value: 0, label: 'Liền' },
  { value: 8, label: 'Nhỏ' },
  { value: 24, label: 'Lớn' },
]
export const BACKGROUND_OPTIONS: { value: ReaderBackground; label: string; color: string }[] = [
  // Đợt 6E: mặc định theo nút Sáng/Tối của web (tối = đen, sáng = trắng ngà).
  { value: 'auto', label: 'Theo giao diện', color: '' },
  { value: 'black', label: 'Đen', color: '#000000' },
  { value: 'gray', label: 'Xám', color: '#2a2b30' },
  { value: 'white', label: 'Trắng', color: '#f4f5f8' },
]
export const FONT_SCALE_OPTIONS: { value: number; label: string }[] = [
  { value: 0.85, label: 'Nhỏ' },
  { value: 1, label: 'Vừa' },
  { value: 1.15, label: 'Lớn' },
  { value: 1.3, label: 'Rất lớn' },
]
// "Truyện tranh" = Patrick Hand nhúng vào web (đợt 5G); hai lựa chọn còn lại dùng phông có sẵn trên máy.
export const FONT_OPTIONS: { value: ReaderFont; label: string; family: string; weight: number }[] = [
  { value: 'comic', label: 'Truyện tranh', family: COMIC_FONT_FAMILY, weight: COMIC_FONT_WEIGHT },
  { value: 'sans', label: 'Không chân', family: '"Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif', weight: 600 },
  { value: 'serif', label: 'Có chân', family: '"Times New Roman", Georgia, "Noto Serif", serif', weight: 600 },
]

export const readerMaxWidth = (prefs: ReaderPrefs) => WIDTH_OPTIONS.find((o) => o.value === prefs.width)?.maxWidth ?? '800px'
export const readerBackgroundColor = (prefs: ReaderPrefs, theme: 'light' | 'dark' = 'dark') =>
  prefs.background === 'auto' ? (theme === 'light' ? '#f4f5f8' : '#000000') : BACKGROUND_OPTIONS.find((o) => o.value === prefs.background)?.color ?? '#000000'
export const isLightReaderBackground = (prefs: ReaderPrefs, theme: 'light' | 'dark') =>
  prefs.background === 'white' || (prefs.background === 'auto' && theme === 'light')
export const readerFontFamily = (prefs: ReaderPrefs) => FONT_OPTIONS.find((o) => o.value === prefs.font)?.family ?? FONT_OPTIONS[0].family
export const readerFontWeight = (prefs: ReaderPrefs) => FONT_OPTIONS.find((o) => o.value === prefs.font)?.weight ?? FONT_OPTIONS[0].weight

const KEY = 'readora-reader-prefs-v1'
const CHANGE_EVENT = 'readora-reader-prefs-change'

let cachedRaw: string | null | undefined
let cachedValue: ReaderPrefs = DEFAULT_READER_PREFS

function pick<T>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? (value as T) : fallback
}

function readPrefs(): ReaderPrefs {
  if (typeof window === 'undefined') return DEFAULT_READER_PREFS
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(KEY)
  } catch {
    return cachedValue
  }
  if (raw === cachedRaw) return cachedValue
  cachedRaw = raw
  try {
    const p = raw ? (JSON.parse(raw) as Partial<ReaderPrefs>) : {}
    // Đợt 17: màn hình điện thoại, chưa chọn cỡ chữ → "Lớn" (trên 390 px chữ dịch trung vị chỉ 12 px).
    const d = window.innerWidth < 640 ? { ...DEFAULT_READER_PREFS, fontScale: 1.15 } : DEFAULT_READER_PREFS
    cachedValue = {
      width: pick(p.width, WIDTH_OPTIONS.map((o) => o.value), d.width),
      gap: pick(p.gap, GAP_OPTIONS.map((o) => o.value), d.gap),
      background: pick(p.background, BACKGROUND_OPTIONS.map((o) => o.value), d.background),
      fontScale: pick(p.fontScale, FONT_SCALE_OPTIONS.map((o) => o.value), d.fontScale),
      font: pick(p.font, FONT_OPTIONS.map((o) => o.value), d.font),
    }
  } catch {
    cachedValue = DEFAULT_READER_PREFS
  }
  return cachedValue
}

export function setReaderPrefs(patch: Partial<ReaderPrefs> | null) {
  const next = patch ? { ...readPrefs(), ...patch } : DEFAULT_READER_PREFS
  try {
    // Đặt lại mặc định = xóa lựa chọn đã lưu, để máy tự dùng mặc định theo màn hình.
    if (patch) window.localStorage.setItem(KEY, JSON.stringify(next))
    else window.localStorage.removeItem(KEY)
  } catch {
    // Hết dung lượng hoặc chế độ riêng tư: bỏ qua, tùy chọn chỉ giữ trong phiên này.
    cachedRaw = undefined
    cachedValue = next
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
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

export const useReaderPrefs = () => useSyncExternalStore(subscribe, readPrefs, () => DEFAULT_READER_PREFS)
