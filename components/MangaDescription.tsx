'use client'

import { Fragment, useState, type ReactNode } from 'react'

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
      parts.push(<a key={index} href={href} target="_blank" rel="noreferrer nofollow" className="text-[#4b43c9] underline underline-offset-2 hover:text-[#4b43c9]">{label}</a>)
    } else if (bold) {
      parts.push(<strong key={index} className="font-semibold text-[#1f2330]">{bold}</strong>)
    }
    last = index + match[0].length
  }
  if (last < line.length) parts.push(line.slice(last))
  return parts
}

export default function MangaDescription({ text }: { text?: string | null }) {
  const [expanded, setExpanded] = useState(false)
  const value = (text ?? '').trim()
  if (!value) return <p className="text-[15px] leading-7 text-[#4a5060]">Chưa có mô tả cho truyện này.</p>

  const long = value.length > COLLAPSE_AFTER
  const lines = value.split(/\r?\n/)
  return (
    <div className="max-w-5xl text-[15px] leading-7 text-[#4a5060]">
      <div className={long && !expanded ? 'relative max-h-44 overflow-hidden' : ''}>
        {lines.map((raw, index) => {
          const line = raw.trim()
          if (!line) return <div key={index} className="h-3" />
          if (/^-{3,}$|^\*{3,}$/.test(line)) return <hr key={index} className="my-3 border-[#dfe2ea]" />
          const bullet = /^[-*•]\s+/.test(line)
          const content = renderInline(line.replace(/^[-*•]\s+/, ''))
          return bullet
            ? <p key={index} className="pl-4 -indent-3">• <Fragment>{content}</Fragment></p>
            : <p key={index}>{content}</p>
        })}
        {long && !expanded && <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#eef0f4] to-transparent" />}
      </div>
      {long && (
        <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-2 text-sm font-semibold text-[#4b43c9] hover:text-[#4b43c9]">
          {expanded ? 'Thu gọn' : 'Xem thêm'}
        </button>
      )}
    </div>
  )
}
