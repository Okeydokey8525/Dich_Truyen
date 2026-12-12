'use client'

import { Flag, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { trackEvent } from '@/lib/analytics'

// Đợt 6D: nút "Báo lỗi" + hộp thoại trong trang đọc. Gửi về /api/report.
export type ChapterReportInfo = { mangaId: string; mangaTitle: string; chapter: string; chapterUrl: string; page: number | null; layout: 'strip' | 'page' }

const REASONS = [
  { value: 'missing-images', label: 'Thiếu ảnh / ảnh không tải được' },
  { value: 'wrong-translation', label: 'Dịch sai hoặc chữ đè lệch' },
  { value: 'wrong-order', label: 'Sai thứ tự trang / sai chương' },
  { value: 'other', label: 'Lỗi khác' },
] as const

export default function ReportChapterButton({ info, className, onDone }: { info: ChapterReportInfo; className: string; onDone: (message: string, kind: 'success' | 'error') => void }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<(typeof REASONS)[number]['value']>('missing-images')
  const [note, setNote] = useState('')
  const [sending, setSending] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])

  const submit = async () => {
    setSending(true)
    try {
      const response = await fetch('/api/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...info, kind: reason, note }),
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(data.error || 'Không gửi được báo lỗi')
      trackEvent('chapter_report', { kind: reason })
      setOpen(false)
      setNote('')
      onDone('Đã gửi báo lỗi. Cảm ơn bạn!', 'success')
    } catch (error) {
      onDone(error instanceof Error ? error.message : 'Không gửi được báo lỗi', 'error')
    } finally {
      setSending(false)
    }
  }

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={className}><Flag className="h-4 w-4" aria-hidden />Báo lỗi</button>
      {/* <dialog> có sẵn: tự giữ focus bên trong, Esc để đóng. */}
      <dialog ref={dialogRef} onClose={() => setOpen(false)} aria-labelledby="report-title" className="m-auto w-[min(92vw,440px)] rounded-2xl bg-surface p-0 text-left text-ink shadow-2xl backdrop:bg-black/70">
        <form method="dialog" onSubmit={(event) => { event.preventDefault(); void submit() }} className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 id="report-title" className="text-lg font-bold">Báo lỗi chương {info.chapter}</h2>
              <p className="mt-1 text-xs text-muted">Gửi kèm tên truyện, chương{info.page ? `, trang ${info.page}` : ''}. Không gửi thông tin cá nhân.</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Đóng" className="rounded-full p-1.5 text-muted hover:bg-surface-2 hover:text-ink"><X className="h-5 w-5" /></button>
          </div>
          <fieldset className="mt-4 space-y-2">
            <legend className="sr-only">Loại lỗi</legend>
            {REASONS.map((item) => (
              <label key={item.value} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm ${reason === item.value ? 'border-accent bg-accent-soft' : 'border-line-strong hover:border-line-x'}`}>
                <input type="radio" name="report-kind" value={item.value} checked={reason === item.value} onChange={() => setReason(item.value)} className="accent-[#4b43c9]" />
                {item.label}
              </label>
            ))}
          </fieldset>
          <label className="mt-4 block text-sm text-ink-soft">
            Mô tả thêm (không bắt buộc)
            <textarea value={note} onChange={(event) => setNote(event.target.value.slice(0, 500))} rows={3} placeholder="Ví dụ: trang 12 bị trắng, câu ở bong bóng thứ hai dịch sai..." className="mt-1.5 w-full resize-none rounded-xl border border-line-strong bg-surface-2 px-3 py-2 text-sm text-ink outline-none placeholder:text-muted-2 focus:border-accent" />
          </label>
          <p className="text-right text-[11px] text-muted-2">{note.length}/500</p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-xl px-4 py-2 text-sm font-semibold text-ink-soft hover:bg-surface-2">Hủy</button>
            <button type="submit" disabled={sending} className="rounded-xl bg-accent px-5 py-2 text-sm font-bold text-white hover:bg-accent-strong disabled:opacity-60">{sending ? 'Đang gửi...' : 'Gửi báo lỗi'}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
