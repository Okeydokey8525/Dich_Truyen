'use client'

import Link from 'next/link'
import { ArrowLeft, ArrowRight, Bell, BookOpen, RefreshCw, Search } from 'lucide-react'
import { FormEvent, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ReadoraHeader from './ReadoraHeaderWithSources'
import ContinueReading from './ContinueReading'
import { languageName, plainDescription, tagName } from '@/lib/viLabels'

export type MangaCard = { id: string; chapterId?: string; title: string; description: string; cover: string | null; tags: string[]; year: number | null; chapter?: string; chapterTitle?: string; group?: string; publishedAt?: string | null; author?: string; language?: string | null }
type Sections = { popularNew: MangaCard[]; recommended: MangaCard[]; latest: MangaCard[]; recentlyAdded: MangaCard[]; selfPublished: MangaCard[]; recentlyUpdated: MangaCard[] }

const emptySections: Sections = { popularNew: [], recommended: [], latest: [], recentlyAdded: [], selfPublished: [], recentlyUpdated: [] }

const ReaderLink = ({ item, children, className = '' }: { item: MangaCard; children: ReactNode; className?: string }) => (
  <Link href={`/manga/${item.id}`} className={className}>{children}</Link>
)

export function Cover({ item, className = '', priority = false }: { item: MangaCard; className?: string; priority?: boolean }) {
  // width/height (tỉ lệ bìa 3:4) giúp trình duyệt giữ chỗ trước khi ảnh về, tránh nhảy bố cục.
  // Ảnh chính của trang (banner) tải ngay với ưu tiên cao; các bìa khác tải lười.
  return item.cover ? <img src={item.cover} alt={item.title} width={256} height={341} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" className={`h-full w-full object-cover ${className}`} /> : <div className={`flex h-full items-center justify-center bg-zinc-800 text-xs text-zinc-600 ${className}`}>Chưa có ảnh bìa</div>
}

function HomeSkeleton() {
  const cards = Array.from({ length: 6 })
  return (
    <div aria-busy="true" aria-label="Đang tải truyện" className="animate-pulse">
      <div className="mt-5 flex h-[420px] items-center gap-7 rounded-xl bg-zinc-900 p-6 sm:p-10">
        <div className="h-[280px] w-[190px] shrink-0 rounded-lg bg-zinc-800 sm:h-[330px] sm:w-[220px]" />
        <div className="flex-1 space-y-4"><div className="h-4 w-40 rounded bg-zinc-800" /><div className="h-10 w-3/4 rounded bg-zinc-800" /><div className="h-4 w-full rounded bg-zinc-800" /><div className="h-4 w-5/6 rounded bg-zinc-800" /></div>
      </div>
      <div className="mt-12 h-8 w-56 rounded bg-zinc-800" />
      <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{cards.map((_, index) => <div key={index}><div className="aspect-[3/4] rounded-lg bg-zinc-800" /><div className="mt-2 h-4 w-4/5 rounded bg-zinc-800" /></div>)}</div>
    </div>
  )
}

function SectionTitle({ children, href, id }: { children: ReactNode; href: string; id: string }) {
  const target = href
  const sectionId = `section-${id}`
  return <div id={sectionId} className="mb-5 scroll-mt-24 flex items-center justify-between"><h2 className="text-2xl font-bold text-zinc-100 sm:text-3xl">{children}</h2><Link href={target} aria-label={`Xem tất cả: ${String(children)}`} className="rounded-full p-1 text-zinc-300 hover:bg-zinc-800 hover:text-white"><ArrowRight className="h-7 w-7" /></Link></div>
}

export default function MangaDexHome() {
  const [sections, setSections] = useState<Sections>(emptySections)
  const [featuredIndex, setFeaturedIndex] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const loadedOnce = useRef(false)

  const load = async (search = '') => {
    setLoading(true)
    setError('')
    try {
      // Không ép no-store: API đã đặt cache ngắn (vài phút) để trang chủ mở nhanh.
      const response = await fetch(`/api/mangadex?action=home${search ? `&q=${encodeURIComponent(search)}` : ''}`)
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Không lấy được dữ liệu MangaDex')
      setSections(data.sections || { ...emptySections, recommended: data.manga || [] })
      setFeaturedIndex(0)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Không lấy được dữ liệu MangaDex')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (loadedOnce.current) return
    loadedOnce.current = true
    void load()
  }, [])
  useEffect(() => {
    if (sections.popularNew.length < 2) return
    const timer = window.setInterval(() => {
      setFeaturedIndex((index) => (index + 1) % sections.popularNew.length)
    }, 6000)
    return () => window.clearInterval(timer)
  }, [sections.popularNew.length])
  const hero = sections.popularNew.length > 0 ? sections.popularNew[featuredIndex % sections.popularNew.length] : undefined
  const latestColumns = useMemo(() => [sections.latest.slice(0, 6), sections.latest.slice(6, 12), sections.latest.slice(12, 18)], [sections.latest])

  return (
    <main className="mangadex-home min-h-screen bg-[#151515] text-[#f1f1f1]">
      <div className="relative mx-auto w-full max-w-[1440px] px-4 pb-20 sm:px-8">
        {hero && <div className="pointer-events-none absolute left-1/2 top-0 z-0 h-[700px] w-screen -translate-x-1/2 overflow-hidden"><div className="absolute inset-0 bg-cover bg-center opacity-35" style={hero.cover ? { backgroundImage: `url(${hero.cover})` } : undefined} /><div className="absolute inset-0 bg-gradient-to-b from-[#151515]/55 via-[#151515]/85 to-[#151515]" /></div>}
        <div className="relative z-10"><ReadoraHeader sticky /></div>
        {/* Đợt 5B: truyện đang đọc dở trên máy này (không có thì không hiện). */}
        <div className="relative z-10"><ContinueReading /></div>

        {error && <div className="mt-4 border-l-4 border-red-500 bg-red-950/30 p-4 text-sm text-red-200">{error}</div>}
        {loading ? <HomeSkeleton /> : <>
          {hero && <section className="relative mt-5 h-[420px] overflow-hidden rounded-xl bg-zinc-900"><div className="absolute inset-0 bg-cover bg-center opacity-35" style={hero.cover ? { backgroundImage: `url(${hero.cover})` } : undefined} /><div className="absolute inset-0 bg-gradient-to-r from-[#151515] via-[#151515]/80 to-transparent" /><div className="relative flex h-full items-center gap-7 overflow-hidden p-6 sm:p-10"><ReaderLink item={hero} className="h-[280px] w-[190px] shrink-0 overflow-hidden rounded-lg shadow-2xl sm:h-[330px] sm:w-[220px]"><Cover item={hero} priority /></ReaderLink><div className="min-w-0 max-w-3xl pr-20 pb-10"><p className="text-sm uppercase tracking-[0.25em] text-zinc-400">Truyện mới nổi bật</p><ReaderLink item={hero}><h1 className="mt-3 line-clamp-2 break-words text-3xl font-black leading-tight sm:text-4xl lg:text-6xl">{hero.title}</h1></ReaderLink><div className="mt-5 flex max-h-16 flex-wrap gap-2 overflow-hidden">{hero.tags.slice(0, 5).map((tag) => <span key={tag} className="rounded bg-zinc-700/80 px-2 py-1 text-xs font-semibold">{tagName(tag)}</span>)}</div><p className="mt-5 line-clamp-4 text-base leading-7 text-zinc-300">{plainDescription(hero.description)}</p><p className="mt-4 truncate text-sm font-medium italic text-zinc-300">{hero.author || ''}</p></div><div className="absolute bottom-6 right-6 flex items-center gap-4"><span className="text-sm font-bold text-zinc-300">{featuredIndex % sections.popularNew.length + 1} / {sections.popularNew.length}</span><button type="button" aria-label="Truyện nổi bật trước" onClick={() => setFeaturedIndex((index) => (index - 1 + sections.popularNew.length) % sections.popularNew.length)} className="rounded-full p-2 text-zinc-200 hover:bg-white/10"><ArrowLeft className="h-7 w-7" /></button><button type="button" aria-label="Truyện nổi bật sau" onClick={() => setFeaturedIndex((index) => (index + 1) % sections.popularNew.length)} className="rounded-full p-2 text-zinc-200 hover:bg-white/10"><ArrowRight className="h-7 w-7" /></button></div></div></section>}

          <section id="latest" className="mt-12 scroll-mt-24"><SectionTitle id="latest-updates" href="/titles/latest">Chương mới cập nhật</SectionTitle><div className="grid gap-6 lg:grid-cols-3">{latestColumns.map((column, columnIndex) => <div key={columnIndex} className="rounded-sm bg-[#2b2b2b] px-4 py-2 sm:px-5">{column.map((item, itemIndex) => <ReaderLink key={`${item.chapterId || item.id}-${itemIndex}`} item={item} className="flex min-h-[118px] gap-4 border-b border-zinc-600/60 py-4 last:border-0"><div className="h-[84px] w-[58px] shrink-0 overflow-hidden rounded-sm bg-zinc-800"><Cover item={item} /></div><div className="min-w-0 flex-1 self-center"><h3 className="line-clamp-1 text-[17px] font-bold leading-6 text-zinc-100">{item.title}</h3><p className="mt-2 line-clamp-1 text-[15px] text-zinc-300">{item.language ? <span className="mr-1.5 rounded bg-zinc-700/70 px-1.5 py-0.5 text-[11px] font-semibold text-zinc-300">{languageName(item.language)}</span> : null}Chương {item.chapter || '—'}{item.chapterTitle ? ` – ${item.chapterTitle}` : ''}</p><p className="mt-1 line-clamp-1 text-[13px] text-zinc-500">◉ {item.group || 'MangaDex'}</p></div></ReaderLink>)}</div>)}</div></section>

          <section className="mt-12"><SectionTitle id="recommended" href="/titles/recommended">Đề xuất</SectionTitle><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{sections.recommended.slice(0, 12).map((item) => <ReaderLink key={item.id} item={item} className="group"><div className="aspect-[3/4] overflow-hidden rounded-lg bg-zinc-800"><Cover item={item} className="transition duration-300 group-hover:scale-105" /></div><h3 className="mt-2 line-clamp-2 text-sm font-semibold text-zinc-200">{item.title}</h3></ReaderLink>)}</div></section>

          <section className="mt-12"><SectionTitle id="recently-updated" href="/titles/recently-updated">Truyện vừa cập nhật</SectionTitle><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{sections.recentlyUpdated.slice(0, 12).map((item) => <ReaderLink key={item.id} item={item} className="group"><div className="aspect-[3/4] overflow-hidden rounded-lg bg-zinc-800"><Cover item={item} className="transition duration-300 group-hover:scale-105" /></div><h3 className="mt-2 line-clamp-2 text-sm font-semibold text-zinc-200">{item.title}</h3></ReaderLink>)}</div></section>

          <section className="mt-12"><SectionTitle id="recently-added" href="/titles/recent">Truyện mới thêm</SectionTitle><div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{sections.recentlyAdded.slice(0, 12).map((item) => <ReaderLink key={item.id} item={item} className="group"><div className="aspect-[3/4] overflow-hidden rounded-lg bg-zinc-800"><Cover item={item} className="transition duration-300 group-hover:scale-105" /></div><h3 className="mt-2 line-clamp-2 text-sm font-semibold text-zinc-200">{item.title}</h3></ReaderLink>)}</div></section>
        </>}
      </div>
    </main>
  )
}


