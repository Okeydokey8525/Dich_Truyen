'use client'

import { useSyncExternalStore } from 'react'
import { THEME_STORAGE_KEY } from '@/lib/themeScript'

// Đợt 6A: chế độ sáng/tối. Lựa chọn lưu ở localStorage; "system" theo cài đặt máy.
// Script THEME_INIT_SCRIPT (lib/themeScript.ts, chèn vào <head> trong app/layout.tsx) đặt data-theme trước khi vẽ
// trang nên không bị chớp màu; hàm ở đây chỉ dùng khi người đọc bấm nút đổi.
export type ThemePreference = 'light' | 'dark' | 'system'

const listeners = new Set<() => void>()
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

const readPreference = (): ThemePreference => {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

const applyTheme = (preference: ThemePreference) => {
  const dark = preference === 'dark' || (preference === 'system' && media().matches)
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
}

export const setThemePreference = (preference: ThemePreference) => {
  try {
    if (preference === 'system') localStorage.removeItem(THEME_STORAGE_KEY)
    else localStorage.setItem(THEME_STORAGE_KEY, preference)
  } catch { /* chế độ riêng tư: vẫn đổi được trong phiên này */ }
  applyTheme(preference)
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  // Đang "Theo máy" mà người dùng đổi sáng/tối của hệ điều hành thì đổi theo ngay.
  const onSystemChange = () => { if (readPreference() === 'system') applyTheme('system'); listener() }
  const onStorage = (event: StorageEvent) => { if (event.key === THEME_STORAGE_KEY) { applyTheme(readPreference()); listener() } }
  const query = media()
  query.addEventListener('change', onSystemChange)
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    query.removeEventListener('change', onSystemChange)
    window.removeEventListener('storage', onStorage)
  }
}

export const useThemePreference = () =>
  useSyncExternalStore(subscribe, readPreference, () => 'system' as ThemePreference)

// Đợt 6E: giao diện đang dùng thật (đã tính "Theo máy"), đọc từ <html data-theme>.
// Máy chủ chưa biết nên trả 'dark' (trang đọc vốn tối); lần vẽ đầu ở trình duyệt sẽ lấy giá trị đúng.
export type ResolvedTheme = 'light' | 'dark'
const readResolved = (): ResolvedTheme => (document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light')
export const useResolvedTheme = () =>
  useSyncExternalStore(subscribe, readResolved, () => 'dark' as ResolvedTheme)
