'use client'

import { Fragment, useEffect, useState, type ReactNode } from 'react'

// Mô tả truyện MangaDex viết bằng markdown (**đậm**, [chữ](link), ---, gạch đầu dòng).
// Hiện thành chữ bình thường + link bấm được; chỉ nhận link http(s). Mô tả dài thì thu gọn (đợt 5A).

const COLLAPSE_AFTER = 600
const URL_BODY = String.raw`https?:\/\/(?:[^()\s]|\([^()\s]*\))+`
const TOKEN = new RegExp(String.raw`\[([^\]]+)\]\((${URL_BODY})\)|(${URL_BODY})|\*\*([^*]+)\*\*`, 'g')

function renderInline(line: string): ReactNode[] {
  const parts: ReactNode[] = []
  let last = 0
  for (const match of line.matchAll(TOKEN)) {
    const index = match.index ?? 0
    if (index > last) parts.push(line.slice(last, index))
    const [, linkText, linkUrl, bareUrl, bold] = match
    if (linkUrl || bareUrl) {
      const href = linkUrl || bareUrl
      const label = (linkText ?? bareUrl).replace(/[<>]/g, '')
      parts.push(<a key={index} href={href} target="_blank" rel="noreferrer nofollow" className="text-accent-fg underline underline-offset-2 hover:text-accent-fg">{label}</a>)
    } else if (bold) {
      parts.push(<strong key={index} className="font-semibold text-ink">{bold}</strong>)
    }
    last = index + match[0].length
  }
  if (last < line.length) parts.push(line.slice(last))
  return parts
}

// Đợt 12A: bản tiếng Việt (dịch máy ở máy chủ, nhớ 30 ngày) tải sau; người đọc chuyển qua lại với bản gốc.
function useVietnameseDescription(mangaId: string | undefined, hasText: boolean) {
  const [result, setResult] = useState<{ id: string; text: string | null } | null>(null)
  useEffect(() => {
    if (!mangaId || !hasText || !/^[0-9a-f-]{36}$/i.test(mangaId)) return
    const controller = new AbortController()
    fetch(`/api/mangadex?action=vi-description&id=${mangaId}`, { signal: controller.signal, priority: 'low' })
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => { if (!controller.signal.aborted) setResult({ id: mangaId, text: typeof value?.description === 'string' ? value.description : null }) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [mangaId, hasText])
  return result && result.id === mangaId ? result.text : null
}

export default function MangaDescription({ text, mangaId }: { text?: string | null; mangaId?: string }) {
  const [expanded, setExpanded] = useState(false)
  const [showOriginal, setShowOriginal] = useState(false)
  const original = (text ?? '').trim()
  const vietnamese = useVietnameseDescription(mangaId, original.length > 0)
  const value = vietnamese && !showOriginal ? vietnamese : original
  if (!original) return <p className="text-[15px] leading-7 text-ink-soft">Chưa có mô tả cho truyện này.</p>

  const long = value.length > COLLAPSE_AFTER
  const lines = value.split(/\r?\n/)
  return (
    <div className="max-w-5xl text-[15px] leading-7 text-ink-soft">
      {vietnamese && (
        <div role="group" aria-label="Ngôn ngữ mô tả" className="mb-2 inline-flex rounded-lg border border-line p-0.5 text-[13px] font-semibold">
          <button type="button" aria-pressed={!showOriginal} onClick={() => setShowOriginal(false)} className={`rounded-md px-2.5 py-1 ${showOriginal ? 'text-muted hover:text-ink' : 'bg-chip text-ink'}`}>Tiếng Việt (dịch máy)</button>
          <button type="button" aria-pressed={showOriginal} onClick={() => setShowOriginal(true)} className={`rounded-md px-2.5 py-1 ${showOriginal ? 'bg-chip text-ink' : 'text-muted hover:text-ink'}`}>Bản gốc</button>
        </div>
      )}
      <div lang={vietnamese && !showOriginal ? 'vi' : undefined} className={long && !expanded ? 'relative max-h-44 overflow-hidden' : ''}>
        {lines.map((raw, index) => {
          const line = raw.trim()
          if (!line) return <div key={index} className="h-3" />
          if (/^-{3,}$|^\*{3,}$/.test(line)) return <hr key={index} className="my-3 border-line" />
          const bullet = /^[-*•]\s+/.test(line)
          const content = renderInline(line.replace(/^[-*•]\s+/, ''))
          return bullet
            ? <p key={index} className="pl-4 -indent-3">• <Fragment>{content}</Fragment></p>
            : <p key={index}>{content}</p>
        })}
        {long && !expanded && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-page to-transparent" />}
      </div>
      {long && (
        <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-2 text-sm font-semibold text-accent-fg hover:text-accent-fg">
          {expanded ? 'Thu gọn' : 'Xem thêm'}
        </button>
      )}
    </div>
  )
}
