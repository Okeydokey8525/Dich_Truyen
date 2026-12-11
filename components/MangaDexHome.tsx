'use client'

import Link from 'next/link'
import { ArrowRight, Bookmark, BookmarkCheck } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import ReadoraHeader from './ReadoraHeaderWithSources'
import ContinueReading from './ContinueReading'
import { setFollow, useLibrary } from '@/lib/library'
import { languageName, statusName, timeAgo } from '@/lib/viLabels'

export type RecentChapter = { id: string; chapter: string; publishedAt: string | null; language: string | null }
export type MangaCard = { id: string; chapterId?: string; title: string; description: string; cover: string | null; tags: string[]; year: number | null; status?: string | null; chapter?: string; chapterTitle?: string; group?: string; publishedAt?: string | null; author?: string; language?: string | null; recentChapters?: RecentChapter[]; follows?: number | null; rating?: number | null }
type Sections = { popularNew: MangaCard[]; recommended: MangaCard[]; latest: MangaCard[]; recentlyAdded: MangaCard[]; selfPublished: MangaCard[]; recentlyUpdated: MangaCard[] }
type TopLists = { week: MangaCard[]; month: MangaCard[]; all: MangaCard[] }

const emptySections: Sections = { popularNew: [], recommended: [], latest: [], recentlyAdded: [], selfPublished: [], recentlyUpdated: [] }
const emptyTop: TopLists = { week: [], month: [], all: [] }

export function Cover({ item, className = '', priority = false }: { item: MangaCard; className?: string; priority?: boolean }) {
  // width/height (tỉ lệ bìa 3:4) giúp trình duyệt giữ chỗ trước khi ảnh về, tránh nhảy bố cục.
  return item.cover ? <img src={item.cover} alt={item.title} width={256} height={341} loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" className={`h-full w-full object-cover ${className}`} /> : <div className={`flex h-full items-center justify-center bg-line text-xs text-ink-soft ${className}`}>Chưa có ảnh bìa</div>
}

// Link mở thẳng trình đọc ở chương đó (cùng dạng link "đọc tiếp" của Tủ truyện).
export const chapterReaderHref = (item: MangaCard) => {
  if (!item.chapterId) return `/manga/${item.id}`
  const params = new URLSearchParams({ reader: '1', manga: item.id, chapter: item.chapter || '', title: item.chapterTitle || '', url: `https://mangadex.org/chapter/${item.chapterId}` })
  return `/?${params}`
}

function FollowButton({ item }: { item: MangaCard }) {
  const library = useLibrary()
  const followed = Boolean(library.follows[item.id])
  const Icon = followed ? BookmarkCheck : Bookmark
  return (
    <button type="button" aria-pressed={followed} aria-label={followed ? `Bỏ theo dõi ${item.title}` : `Theo dõi ${item.title}`} title={followed ? 'Đang theo dõi' : 'Theo dõi'}
      onClick={() => setFollow({ mangaId: item.id, title: item.title, cover: item.cover }, !followed)}
      className={`absolute right-1.5 top-1.5 flex h-9 w-9 items-center justify-center rounded-lg shadow-sm ${followed ? 'bg-accent text-white' : 'bg-surface/95 text-accent-fg hover:bg-surface'}`}>
      <Icon className="h-4 w-4" />
    </button>
  )
}

// Thẻ truyện kiểu web truyện Việt: nhãn trên ảnh bìa, nút theo dõi, tên căn giữa, chương bên dưới.
export function MangaTile({ item, badge, priority = false, showChapter = false }: { item: MangaCard; badge?: string; priority?: boolean; showChapter?: boolean }) {
  const isVietnamese = item.language === 'vi'
  return (
    <div className="group min-w-0">
      <div className="relative">
        <Link href={`/manga/${item.id}`} className="block aspect-[3/4] overflow-hidden rounded-lg bg-line">
          <Cover item={item} priority={priority} className="transition duration-300 group-hover:scale-105" />
        </Link>
        {badge && <span className="pointer-events-none absolute left-1.5 top-1.5 rounded-md bg-[#1f2330]/90 px-1.5 py-0.5 text-[11px] font-semibold text-white">{badge}</span>}
        {showChapter && item.language && <span className={`pointer-events-none absolute bottom-1.5 left-1.5 max-w-[calc(100%-12px)] truncate rounded-md px-1.5 py-0.5 text-[11px] font-bold text-white ${isVietnamese ? 'bg-[#0f7a6c]' : 'bg-[#1f2330]/90'}`}>{languageName(item.language)}</span>}
        <FollowButton item={item} />
      </div>
      <Link href={`/manga/${item.id}`} className="mt-2 block truncate text-center text-sm font-bold text-ink hover:text-accent-fg">{item.title}</Link>
      {showChapter && item.recentChapters && item.recentChapters.length > 1
        ? <ChapterLines item={item} />
        : showChapter
          ? <Link href={chapterReaderHref(item)} className="mt-0.5 block truncate text-center text-[13px] text-ink-soft hover:text-accent-fg">Chương {item.chapter || '—'}</Link>
          : <p className="mt-0.5 truncate text-center text-[13px] text-ink-soft">{statusName(item.status)}{item.year ? ` · ${item.year}` : ''}</p>}
    </div>
  )
}

// Đợt 6B: 3 chương mới nhất dưới ô truyện (giống NetTruyen): số chương bên trái, thời gian bên phải.
function ChapterLines({ item }: { item: MangaCard }) {
  return (
    <ul className="mt-1 space-y-0.5">
      {(item.recentChapters ?? []).map((chapter) => (
        <li key={chapter.id} className="flex items-baseline justify-between gap-2 text-[12.5px]">
          <Link href={chapterReaderHref({ ...item, chapterId: chapter.id, chapter: chapter.chapter, chapterTitle: '' })} className="truncate text-ink-soft hover:text-accent-fg">Chương {chapter.chapter}</Link>
          <span className="shrink-0 text-[11.5px] italic text-muted-2">{timeAgo(chapter.publishedAt)}</span>
        </li>
      ))}
    </ul>
  )
}

const formatFollows = (value?: number | null) => {
  if (typeof value !== 'number') return ''
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr`
  if (value >= 1_000) return `${(value / 1_000).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} N`
  return value.toLocaleString('vi-VN')
}

const TOP_TABS = [
  { id: 'week', label: 'Top tuần', href: '/titles/top-week', note: 'Theo dõi nhiều nhất trong các truyện có chương mới 7 ngày qua (MangaDex)' },
  { id: 'month', label: 'Top tháng', href: '/titles/top-month', note: 'Theo dõi nhiều nhất trong các truyện có chương mới 30 ngày qua (MangaDex)' },
  { id: 'all', label: 'Mọi lúc', href: '/titles/recommended', note: 'Theo dõi nhiều nhất trên MangaDex từ trước tới nay' },
] as const

// Đợt 6B: cột bảng xếp hạng kiểu "Top Tháng / Tuần / Ngày" của NetTruyen.
function TopRanking({ top }: { top: TopLists }) {
  const [tab, setTab] = useState<(typeof TOP_TABS)[number]['id']>('week')
  const current = TOP_TABS.find((item) => item.id === tab) ?? TOP_TABS[0]
  const list = top[tab]
  return (
    <section aria-labelledby="top-ranking-title" className="rounded-xl border border-line bg-surface">
      <h2 id="top-ranking-title" className="sr-only">Bảng xếp hạng</h2>
      <div role="tablist" aria-label="Bảng xếp hạng" className="grid grid-cols-3 border-b border-line">
        {TOP_TABS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`py-3 text-sm font-bold ${tab === item.id ? 'border-b-2 border-accent text-accent-fg' : 'text-muted hover:text-ink'}`}>{item.label}</button>)}
      </div>
      <p className="px-4 pt-3 text-[11.5px] leading-snug text-muted-2">{current.note}</p>
      <ol className="p-2">
        {list.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted">Chưa có dữ liệu.</li>}
        {list.map((item, index) => (
          <li key={item.id}>
            <Link href={`/manga/${item.id}`} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
              <span className={`w-7 shrink-0 text-center text-lg font-black tabular-nums ${index === 0 ? 'text-[#e0a100]' : index === 1 ? 'text-[#8a94a6]' : index === 2 ? 'text-[#c0703a]' : 'text-muted-2'}`}>{String(index + 1).padStart(2, '0')}</span>
              <span className="h-14 w-10 shrink-0 overflow-hidden rounded bg-chip"><Cover item={item} /></span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-sm font-semibold text-ink">{item.title}</span>
                {typeof item.follows === 'number' && <span className="mt-0.5 block text-xs text-muted">{formatFollows(item.follows)} theo dõi{typeof item.rating === 'number' ? ` · ★ ${item.rating.toLocaleString('vi-VN')}` : ''}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ol>
      <Link href={current.href} className="flex items-center justify-center gap-1 border-t border-line py-3 text-sm font-semibold text-accent-fg hover:text-accent-strong-fg">Xem cả bảng <ArrowRight className="h-4 w-4" /></Link>
    </section>
  )
}

export function SectionTitle({ children, href }: { children: ReactNode; href?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-xl font-extrabold text-ink sm:text-2xl">{children}</h2>
      {href && <Link href={href} className="flex shrink-0 items-center gap-1 text-sm font-semibold text-accent-fg hover:text-accent-strong-fg">Xem tất cả <ArrowRight className="h-4 w-4" /></Link>}
    </div>
  )
}

const MoreButton = ({ href, children }: { href: string; children: ReactNode }) => (
  <div className="mt-5 flex justify-center"><Link href={href} className="rounded-full bg-accent px-6 py-3 text-[15px] font-bold text-white hover:bg-accent-strong">{children}</Link></div>
)

const QUICK_LINKS = [
  { href: '/titles/manga', label: 'Manga · Nhật', color: 'bg-accent' },
  { href: '/titles/manhwa', label: 'Manhwa · Hàn', color: 'bg-[#0f7a6c]' },
  { href: '/titles/manhua', label: 'Manhua · Trung', color: 'bg-[#b4532a]' },
  { href: '/tu-truyen', label: 'Tủ truyện', color: 'bg-[#1f2330]' },
]

function HomeSkeleton() {
  const cards = Array.from({ length: 12 })
  return (
    <div aria-busy="true" aria-label="Đang tải truyện" className="animate-pulse">
      <div className="h-7 w-56 rounded bg-line" />
      <div className="mt-4 grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{cards.map((_, index) => <div key={index}><div className="aspect-[3/4] rounded-lg bg-line" /><div className="mx-auto mt-2 h-4 w-4/5 rounded bg-line" /></div>)}</div>
    </div>
  )
}

// Đợt 6B: trang chủ chia 2 cột từ màn hình rộng (≥1280 px): lưới truyện bên trái, bảng xếp hạng bên phải.
// Lưới 5 cột, 15 truyện; điện thoại 2 cột thì ẩn truyện thứ 15 cho chẵn hàng.
const GRID = 'grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 md:grid-cols-5 [&>*:nth-child(15)]:max-sm:hidden'
const HOME_GRID_COUNT = 15

export default function MangaDexHome() {
  const [sections, setSections] = useState<Sections>(emptySections)
  const [top, setTop] = useState<TopLists>(emptyTop)
  const [recentChapters, setRecentChapters] = useState<Record<string, RecentChapter[]>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const loadedOnce = useRef(false)

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      // Không ép no-store: API đã đặt cache ngắn (vài phút) để trang chủ mở nhanh.
      const response = await fetch('/api/mangadex?action=home')
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Không lấy được dữ liệu MangaDex')
      const nextSections: Sections = data.sections || { ...emptySections, recommended: data.manga || [] }
      setSections(nextSections)
      setTop(data.top || emptyTop)
      // Lấy 3 chương mới của từng truyện sau khi trang đã hiện (không chặn trang chủ).
      const ids = nextSections.latest.slice(0, HOME_GRID_COUNT).map((item) => item.id).filter(Boolean)
      if (ids.length > 0) {
        void fetch(`/api/mangadex?action=recent-chapters&ids=${ids.join(',')}`)
          .then((result) => (result.ok ? result.json() : null))
          .then((value) => { if (value?.chapters) setRecentChapters(value.chapters) })
          .catch(() => undefined)
      }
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

  return (
    <main className="mangadex-home min-h-screen bg-page text-ink">
      <ReadoraHeader sticky />
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-5 sm:px-8">
        <nav aria-label="Lối tắt" className="mb-6 grid grid-cols-2 gap-2 sm:hidden">
          {QUICK_LINKS.map((link) => <Link key={link.href} href={link.href} className={`flex min-h-12 items-center justify-center rounded-xl text-[15px] font-bold text-white ${link.color}`}>{link.label}</Link>)}
        </nav>

        {/* Đợt 5B: truyện đang đọc dở trên máy này (không có thì không hiện). */}
        <ContinueReading />

        {error && <div className="mt-6 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-800 dark:text-red-200">{error} <button type="button" onClick={() => void load()} className="ml-2 font-semibold underline">Thử lại</button></div>}
        {loading ? <div className="mt-6"><HomeSkeleton /></div> : <>
          {sections.popularNew.length > 0 && <section className="mt-6">
            <SectionTitle>Truyện mới nổi bật</SectionTitle>
            <div className="-mx-4 flex snap-x scroll-px-4 gap-3.5 overflow-x-auto px-4 pb-2 sm:-mx-8 sm:scroll-px-8 sm:px-8">
              {sections.popularNew.map((item, index) => <div key={item.id} className="w-[140px] shrink-0 snap-start sm:w-[170px]"><MangaTile item={item} badge="Mới nổi bật" priority={index < 4} /></div>)}
            </div>
          </section>}

          <div className="mt-8 grid gap-x-8 gap-y-10 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0">
              <section>
                <SectionTitle href="/titles/latest">Chương mới cập nhật</SectionTitle>
                <div className={GRID}>{sections.latest.slice(0, HOME_GRID_COUNT).map((item, index) => <MangaTile key={`${item.chapterId || item.id}-${index}`} item={{ ...item, recentChapters: recentChapters[item.id] ?? item.recentChapters }} badge={timeAgo(item.publishedAt) || undefined} showChapter />)}</div>
                <MoreButton href="/titles/latest">Xem thêm truyện mới cập nhật</MoreButton>
              </section>

              {/* Dưới 1280 px: bảng xếp hạng nằm giữa hai lưới truyện. */}
              <div className="mt-10 xl:hidden"><TopRanking top={top} /></div>

              <section className="mt-10">
                <SectionTitle href="/titles/recommended">Đề xuất cho bạn</SectionTitle>
                <div className={GRID}>{sections.recommended.slice(0, HOME_GRID_COUNT).map((item) => <MangaTile key={item.id} item={item} />)}</div>
                <MoreButton href="/titles/recommended">Xem thêm đề xuất</MoreButton>
              </section>
            </div>
            <aside className="hidden xl:block"><TopRanking top={top} /></aside>
          </div>
        </>}
      </div>
    </main>
  )
}
