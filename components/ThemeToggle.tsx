'use client'

import { Monitor, Moon, Sun } from 'lucide-react'
import { setThemePreference, useThemePreference, type ThemePreference } from '@/lib/theme'

// Đợt 6A: nút đổi Sáng → Tối → Theo máy trên thanh đầu trang (giống nút bóng đèn của các web truyện).
const NEXT: Record<ThemePreference, ThemePreference> = { light: 'dark', dark: 'system', system: 'light' }
const LABEL: Record<ThemePreference, string> = { light: 'Sáng', dark: 'Tối', system: 'Theo máy' }

export default function ThemeToggle() {
  const preference = useThemePreference()
  const Icon = preference === 'light' ? Sun : preference === 'dark' ? Moon : Monitor
  const next = NEXT[preference]
  return <button
    type="button"
    onClick={() => setThemePreference(next)}
    aria-label={`Giao diện: ${LABEL[preference]}. Bấm để chuyển sang ${LABEL[next]}`}
    title={`Giao diện: ${LABEL[preference]} (bấm để đổi)`}
    className="flex h-10 w-10 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-line-strong text-sm font-semibold text-ink hover:bg-surface-2 lg:w-auto lg:px-2.5"
  >
    <Icon className="h-[18px] w-[18px]" aria-hidden />
    <span className="hidden lg:inline">{LABEL[preference]}</span>
  </button>
}
