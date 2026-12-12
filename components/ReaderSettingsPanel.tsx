'use client'

// Bảng tùy chọn đọc (đợt 5D). Đổi là áp ngay, tự lưu trên máy; chỉ dùng cho chế độ cuộn dọc.
import { useEffect, type ReactNode } from 'react'
import { X } from 'lucide-react'
import {
  BACKGROUND_OPTIONS, FONT_OPTIONS, FONT_SCALE_OPTIONS, GAP_OPTIONS, WIDTH_OPTIONS,
  setReaderPrefs, type ReaderPrefs,
} from '@/lib/readerPrefs'

type Option<T> = { value: T; label: string }

function Row<T extends string | number>({ label, options, value, onChange, renderLabel }: {
  label: string
  options: Option<T>[]
  value: T
  onChange: (value: T) => void
  renderLabel?: (option: Option<T>) => ReactNode
}) {
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-2">{label}</p>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const active = option.value === value
          return (
            <button
              key={String(option.value)}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onChange(option.value)}
              className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
                active ? 'border-accent bg-accent text-white' : 'border-line-strong bg-surface text-ink-2 hover:border-accent hover:text-accent-fg'
              }`}
            >
              {renderLabel ? renderLabel(option) : option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

export default function ReaderSettingsPanel({ prefs, onClose }: { prefs: ReaderPrefs; onClose: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="Tùy chọn đọc">
      <button type="button" aria-label="Đóng" onClick={onClose} className="absolute inset-0 cursor-default bg-black/40" />
      <div className="relative max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-2xl bg-surface p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink shadow-2xl sm:rounded-2xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold">Tùy chọn đọc</h2>
          <button type="button" aria-label="Đóng" onClick={onClose} className="rounded-full p-1.5 text-muted hover:bg-surface-2">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4">
          <Row label="Bề rộng trang" options={WIDTH_OPTIONS} value={prefs.width} onChange={(width) => setReaderPrefs({ width })} />
          <Row label="Khoảng cách giữa các trang" options={GAP_OPTIONS} value={prefs.gap} onChange={(gap) => setReaderPrefs({ gap })} />
          <Row
            label="Màu nền"
            options={BACKGROUND_OPTIONS}
            value={prefs.background}
            onChange={(background) => setReaderPrefs({ background })}
            renderLabel={(option) => (
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded-full border border-line-x" style={option.value === 'auto' ? { background: 'linear-gradient(135deg, #f4f5f8 50%, #000 50%)' } : { backgroundColor: BACKGROUND_OPTIONS.find((o) => o.value === option.value)?.color }} />
                {option.label}
              </span>
            )}
          />
          <Row label="Cỡ chữ bản dịch" options={FONT_SCALE_OPTIONS} value={prefs.fontScale} onChange={(fontScale) => setReaderPrefs({ fontScale })} />
          <Row
            label="Kiểu chữ bản dịch"
            options={FONT_OPTIONS}
            value={prefs.font}
            onChange={(font) => setReaderPrefs({ font })}
            renderLabel={(option) => <span style={{ fontFamily: FONT_OPTIONS.find((o) => o.value === option.value)?.family }}>{option.label}</span>}
          />
        </div>
        <p className="mt-4 text-xs leading-relaxed text-muted-2">
          Lưu trên máy này, áp cho chế độ cuộn dọc. Chữ lớn vẫn tự thu nhỏ nếu khung thoại không đủ chỗ.
        </p>
        <div className="mt-4 flex justify-between gap-2">
          <button type="button" onClick={() => setReaderPrefs(null)} className="rounded-full border border-line-strong px-4 py-2 text-sm font-semibold text-ink-soft hover:border-accent hover:text-accent-fg">
            Đặt lại mặc định
          </button>
          <button type="button" onClick={onClose} className="rounded-full bg-accent px-5 py-2 text-sm font-semibold text-white hover:bg-accent-strong">
            Xong
          </button>
        </div>
      </div>
    </div>
  )
}
