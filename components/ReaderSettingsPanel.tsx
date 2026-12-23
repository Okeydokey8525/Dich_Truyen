'use client'

// Bảng tùy chọn đọc (đợt 5D). Đổi là áp ngay, tự lưu trên máy; chỉ dùng cho chế độ cuộn dọc.
import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { setSeriesNames, useSeriesNames } from '@/lib/nameGlossary'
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

// Đợt 14: bảng tên riêng của truyện đang đọc (lưu trên máy này, áp khi hiển thị bản dịch).
function SeriesNames({ series, suggestions }: { series: string; suggestions: string[] }) {
  const entries = useSeriesNames(series)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const known = new Set(entries.map((entry) => entry.from.toLowerCase()))
  const add = (event: FormEvent) => {
    event.preventDefault()
    if (!from.trim() || !to.trim()) return
    setSeriesNames(series, [...entries.filter((entry) => entry.from.toLowerCase() !== from.trim().toLowerCase()), { from, to }])
    setFrom('')
    setTo('')
  }
  const input = 'min-w-0 flex-1 rounded-lg border border-line-strong bg-page px-2.5 py-1.5 text-sm text-ink placeholder:text-muted-2 focus:border-accent focus:outline-none'
  return (
    <div>
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-2">Tên riêng của truyện này</p>
      {entries.length > 0 && (
        <ul className="mb-2 space-y-1">
          {entries.map((entry) => (
            <li key={entry.from} className="flex items-center gap-2 rounded-lg bg-surface-2 px-2.5 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate"><span className="text-muted">{entry.from}</span> → <b>{entry.to}</b></span>
              <button type="button" aria-label={`Xóa ${entry.from}`} onClick={() => setSeriesNames(series, entries.filter((item) => item !== entry))} className="rounded-full p-1 text-muted hover:bg-chip hover:text-ink">
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex items-center gap-1.5">
        <input aria-label="Chữ trong bản dịch" placeholder="Chữ trong bản dịch" value={from} onChange={(event) => setFrom(event.target.value)} className={input} />
        <span className="text-muted">→</span>
        <input aria-label="Đổi thành" placeholder="Đổi thành" value={to} onChange={(event) => setTo(event.target.value)} className={input} />
        <button type="submit" disabled={!from.trim() || !to.trim()} className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-white hover:bg-accent-strong disabled:opacity-40">Thêm</button>
      </form>
      {suggestions.filter((word) => !known.has(word.toLowerCase())).length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-muted-2">Gặp trong chương:</span>
          {suggestions.filter((word) => !known.has(word.toLowerCase())).map((word) => (
            <button key={word} type="button" onClick={() => { setFrom(word); setTo(word) }} className="rounded-full border border-line-strong px-2.5 py-0.5 text-xs font-semibold text-ink-2 hover:border-accent hover:text-accent-fg">
              {word}
            </button>
          ))}
        </div>
      )}
      <p className="mt-1.5 text-xs leading-relaxed text-muted-2">Đổi một lần, mọi chương của truyện này hiển thị theo. Xóa dòng là bản dịch gốc hiện lại.</p>
    </div>
  )
}

export default function ReaderSettingsPanel({ prefs, onClose, series = '', nameSuggestions = [] }: { prefs: ReaderPrefs; onClose: () => void; series?: string; nameSuggestions?: string[] }) {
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
          {series && <SeriesNames series={series} suggestions={nameSuggestions} />}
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
