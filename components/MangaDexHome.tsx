'use client'

import Link from 'next/link'
import { ArrowRight, BookOpen, Bookmark, BookmarkCheck, Sparkles, Star, Users } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react'
import ReadoraHeader from './ReadoraHeaderWithSources'
import ContinueReading from './ContinueReading'
import { setFollow, useLibrary } from '@/lib/library'
import { languageName, statusName, tagName, timeAgo } from '@/lib/viLabels'
import { GENRES } from '@/lib/genres'
import { encodeSeeds, seedWeight, type Seed } from '@/lib/recommend'

export type RecentChapter = { id: string; chapter: string; publishedAt: string | null; language: string | null }
export type MangaCard = { id: string; chapterId?: string; title: string; description: string; cover: string | null; tags: string[]; year: number | null; status?: string | null; chapter?: string; chapterTitle?: string; group?: string; publishedAt?: string | null; author?: string; language?: string | null; recentChapters?: RecentChapter[]; follows?: number | null; rating?: number | null; reason?: string | null }
type TopLists = { week: MangaCard[]; month: MangaCard[]; all: MangaCard[] }
export type HomePrimary = { popularNew: MangaCard[]; latest: MangaCard[] }
type HomeExtra = { recommended: MangaCard[]; recentlyAdded: MangaCard[]; top: TopLists }

const emptyTop: TopLists = { week: [], month: [], all: [] }

// Dùng chung một observer cho các bìa; ngưỡng theo chiều ngang là 0 để tránh tải trước cả dải cuộn.
const coverCallbacks = new WeakMap<Element, () => void>()
let coverObserver: IntersectionObserver | undefined
function observeCover(node: HTMLElement, show: () => void) {
  if (!('IntersectionObserver' in window)) {
    show()
    return
  }
  coverObserver ??= new IntersectionObserver((entries, observer) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue
      coverCallbacks.get(entry.target)?.()
      coverCallbacks.delete(entry.target)
      observer.unobserve(entry.target)
    }
  }, { rootMargin: '80px 0px' })
  const observer = coverObserver
  coverCallbacks.set(node, show)
  observer.observe(node)
  return () => {
    observer.unobserve(node)
    coverCallbacks.delete(node)
  }
}

export function Cover({ item, className = '', priority = false, home = false }: { item: MangaCard; className?: string; priority?: boolean; home?: boolean }) {
  const [near, setNear] = useState(false)
  const watch = useCallback((node: HTMLSpanElement | null) => {
    if (node) return observeCover(node, () => setNear(true))
  }, [])
  if (!item.cover) return <span className={`flex h-full items-center justify-center bg-line text-xs text-ink-soft ${className}`}>Chưa có ảnh bìa</span>
  if (home && !priority && !near) return <span ref={watch} className="block h-full w-full" aria-hidden="true" />

  // 256 px đủ cho thẻ trang chủ. Giữ lại URL gốc trong Tủ truyện và trang chi tiết.
  const src = home && item.cover.startsWith('/api/image-proxy?url=https%3A%2F%2Fuploads.mangadex.org%2Fcovers%2F')
    ? item.cover.replace(/\.512\.jpg$/, '.256.jpg')
    : item.cover
  return <img src={src} alt={item.title} width={256} height={341} loading={home || priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} decoding="async" className={`h-full w-full object-cover ${className}`} />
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
export function MangaTile({ item, badge, priority = false, showChapter = false, home = false }: { item: MangaCard; badge?: string; priority?: boolean; showChapter?: boolean; home?: boolean }) {
  const isVietnamese = item.language === 'vi'
  return (
    <div className="group min-w-0">
      <div className="relative">
        <Link href={`/manga/${item.id}`} aria-label={item.title} prefetch={home ? false : undefined} className="block aspect-[3/4] overflow-hidden rounded-lg bg-line">
          <Cover item={item} priority={priority} home={home} className="transition duration-300 group-hover:scale-105" />
        </Link>
        {badge && <span suppressHydrationWarning className="pointer-events-none absolute left-1.5 top-1.5 rounded-md bg-[#1f2330]/90 px-1.5 py-0.5 text-[11px] font-semibold text-white">{badge}</span>}
        {showChapter && item.language && <span className={`pointer-events-none absolute bottom-1.5 left-1.5 max-w-[calc(100%-12px)] truncate rounded-md px-1.5 py-0.5 text-[11px] font-bold text-white ${isVietnamese ? 'bg-[#0f7a6c]' : 'bg-[#1f2330]/90'}`}>{languageName(item.language)}</span>}
        <FollowButton item={item} />
      </div>
      <Link href={`/manga/${item.id}`} prefetch={home ? false : undefined} className="mt-2 block truncate text-center text-sm font-bold text-ink hover:text-accent-fg">{item.title}</Link>
      {showChapter && item.recentChapters && item.recentChapters.length > 1
        ? <ChapterLines item={item} home={home} />
        : showChapter
          ? <Link href={chapterReaderHref(item)} prefetch={home ? false : undefined} className="mt-0.5 block truncate text-center text-[13px] text-ink-soft hover:text-accent-fg">Chương {item.chapter || '—'}</Link>
          : item.reason
            ? <p className="mt-0.5 truncate text-center text-[12.5px] text-accent-fg" title={item.reason}>{item.reason}</p>
            : <p className="mt-0.5 truncate text-center text-[13px] text-ink-soft">{statusName(item.status)}{item.year ? ` · ${item.year}` : ''}</p>}
    </div>
  )
}

// Đợt 6B: 3 chương mới nhất dưới ô truyện (giống NetTruyen): số chương bên trái, thời gian bên phải.
function ChapterLines({ item, home }: { item: MangaCard; home: boolean }) {
  return (
    <ul className="mt-1 space-y-0.5">
      {(item.recentChapters ?? []).map((chapter) => (
        <li key={chapter.id} className="flex items-baseline justify-between gap-2 text-[12.5px]">
          <Link href={chapterReaderHref({ ...item, chapterId: chapter.id, chapter: chapter.chapter, chapterTitle: '' })} prefetch={home ? false : undefined} className="truncate text-ink-soft hover:text-accent-fg">Chương {chapter.chapter}</Link>
          <span suppressHydrationWarning className="shrink-0 text-[11.5px] italic text-muted-2">{timeAgo(chapter.publishedAt)}</span>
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
function TopRanking({ top, loading }: { top: TopLists; loading: boolean }) {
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
        {list.length === 0 && <li className="px-2 py-6 text-center text-sm text-muted">{loading ? 'Đang tải…' : 'Chưa có dữ liệu.'}</li>}
        {list.map((item, index) => (
          <li key={item.id}>
            <Link href={`/manga/${item.id}`} prefetch={false} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
              <span className={`w-7 shrink-0 text-center text-lg font-black tabular-nums ${index === 0 ? 'text-[#e0a100]' : index === 1 ? 'text-[#8a94a6]' : index === 2 ? 'text-[#c0703a]' : 'text-muted-2'}`}>{String(index + 1).padStart(2, '0')}</span>
              <span className="h-14 w-10 shrink-0 overflow-hidden rounded bg-chip"><Cover item={item} home /></span>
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

// Đợt 6E: lấp cột phải dưới bảng xếp hạng (màn hình ≥1280 px).
function NewlyAdded({ items }: { items: MangaCard[] }) {
  if (items.length === 0) return null
  return (
    <section aria-labelledby="newly-added-title" className="rounded-xl border border-line bg-surface">
      <h2 id="newly-added-title" className="border-b border-line px-4 py-3 text-base font-extrabold text-ink">Truyện mới lên MangaDex</h2>
      <ul className="p-2">
        {items.map((item) => (
          <li key={item.id}>
            <Link href={`/manga/${item.id}`} prefetch={false} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-surface-2">
              <span className="h-14 w-10 shrink-0 overflow-hidden rounded bg-chip"><Cover item={item} home /></span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-sm font-semibold text-ink">{item.title}</span>
                <span className="mt-0.5 block truncate text-xs text-muted">{item.tags.slice(0, 2).join(' · ') || statusName(item.status)}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link href="/titles/recent" className="flex items-center justify-center gap-1 border-t border-line py-3 text-sm font-semibold text-accent-fg hover:text-accent-strong-fg">Xem thêm <ArrowRight className="h-4 w-4" /></Link>
    </section>
  )
}

// Thể loại hay đọc nhất trên web truyện Việt (đặt tay, không lấy số liệu).
const FEATURED_GENRES = ['hanh-dong', 'chuyen-sinh', 'isekai', 'vo-thuat', 'phep-thuat', 'hai-huoc', 'lang-man', 'hoc-duong', 'kinh-di', 'bi-an', 'the-thao', 'doi-thuong', 'shounen', 'seinen', 'shoujo']

function FeaturedGenres() {
  const genres = FEATURED_GENRES.map((slug) => GENRES.find((genre) => genre.slug === slug)).filter((genre): genre is (typeof GENRES)[number] => Boolean(genre))
  return (
    <section aria-labelledby="featured-genres-title" className="rounded-xl border border-line bg-surface p-4">
      <h2 id="featured-genres-title" className="mb-3 text-base font-extrabold text-ink">Thể loại nổi bật</h2>
      <div className="flex flex-wrap gap-2">
        {genres.map((genre) => <Link key={genre.slug} href={`/the-loai/${genre.slug}`} className="rounded-full border border-line-strong bg-surface px-3 py-1.5 text-[13px] font-semibold text-ink-2 hover:border-accent hover:text-accent-fg">{genre.name}</Link>)}
      </div>
      <Link href="/search?sort=popular" className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-accent-fg hover:text-accent-strong-fg">Tìm nâng cao <ArrowRight className="h-4 w-4" /></Link>
    </section>
  )
}

// Đợt 6E: hạt giống đề xuất = truyện trong tủ (theo dõi, đã đọc), có trọng số (lib/recommend.ts).
function useRecommendSeeds() {
  const library = useLibrary()
  return useMemo(() => {
    // Mốc thời gian = lần đọc gần nhất trong tủ (hàm thuần, không gọi Date.now lúc vẽ): truyện đọc lâu trước đó nhẹ dần.
    const now = Math.max(0, ...Object.values(library.history).map((entry) => entry.updatedAt))
    const ids = new Set([...Object.keys(library.follows), ...Object.keys(library.history)])
    const seeds: Seed[] = [...ids].map((id) => ({
      id,
      weight: seedWeight({
        followed: Boolean(library.follows[id]),
        lastReadAt: library.history[id]?.updatedAt,
        chaptersRead: Math.ceil((library.read[id]?.length ?? 0) / 2), // mỗi chương lưu 2 khóa (id + số chương)
        now,
      }),
    }))
    // Làm tròn trọng số về 0,5 để khóa cache ổn định trong ngày (không đổi theo từng phút).
    return encodeSeeds(seeds.sort((a, b) => b.weight - a.weight).slice(0, 30).map((seed) => ({ ...seed, weight: Math.max(0.5, Math.round(seed.weight * 2) / 2) })))
  }, [library])
}

type Recommendation = { key: string; mode: 'personal' | 'trending'; basis?: 'growth' | 'follows'; taste: string[]; manga: MangaCard[] }
// Đợt 11A/11B: mô tả tiếng Việt + lượt theo dõi/điểm cho khung nổi bật (tải sau, nhớ 24 giờ trên máy).
type HeroExtra = { descriptions: Record<string, string>; stats: Record<string, { follows: number | null; rating: number | null }> }
const HERO_CACHE_KEY = 'readora-hero-extra-v1'
const subscribeNothing = () => () => {}

export function SectionTitle({ children, href }: { children: ReactNode; href?: string }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h2 className="text-xl font-bold text-ink sm:text-2xl">{children}</h2>
      {href && <Link href={href} className="flex shrink-0 items-center gap-1 text-sm font-semibold text-accent-fg hover:text-accent-strong-fg">Xem tất cả <ArrowRight className="h-4 w-4" /></Link>}
    </div>
  )
}

function HeroStats({ item, stats }: { item: MangaCard; stats?: { follows: number | null; rating: number | null } }) {
  const library = useLibrary()
  const followed = Boolean(library.follows[item.id])
  const FollowIcon = followed ? BookmarkCheck : Bookmark
  const rows: Array<{ icon: ReactNode; label: string; value: string }> = []
  if (typeof stats?.rating === 'number') rows.push({ icon: <Star className="h-4 w-4 text-[#e0a100]" />, label: 'Điểm MangaDex', value: stats.rating.toLocaleString('vi-VN') })
  if (typeof stats?.follows === 'number') rows.push({ icon: <Users className="h-4 w-4 text-accent-fg" />, label: 'Theo dõi', value: formatFollows(stats.follows) })
  rows.push({ icon: <Sparkles className="h-4 w-4 text-accent-fg" />, label: 'Tình trạng', value: `${statusName(item.status)}${item.year ? ` · ${item.year}` : ''}` })
  return (
    <div className="hidden w-full self-center rounded-xl border border-line bg-surface/85 p-4 shadow-sm backdrop-blur lg:block">
      <dl className="space-y-2.5">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center gap-2.5 text-sm">
            {row.icon}
            <dt className="text-muted">{row.label}</dt>
            <dd className="ml-auto font-bold text-ink">{row.value}</dd>
          </div>
        ))}
      </dl>
      <Link href={`/manga/${item.id}`} className="mt-4 flex items-center justify-center gap-2 rounded-lg bg-accent py-2.5 text-sm font-bold text-white hover:bg-accent-strong"><BookOpen className="h-4 w-4" />Đọc ngay</Link>
      <button type="button" aria-pressed={followed} onClick={() => setFollow({ mangaId: item.id, title: item.title, cover: item.cover }, !followed)}
        className={`mt-2 flex w-full items-center justify-center gap-2 rounded-lg border py-2.5 text-sm font-bold ${followed ? 'border-accent text-accent-fg' : 'border-line-strong text-ink-2 hover:border-accent hover:text-accent-fg'}`}>
        <FollowIcon className="h-4 w-4" />{followed ? 'Đang theo dõi' : 'Theo dõi'}
      </button>
    </div>
  )
}

function PopularNewHero({ items, extra }: { items: MangaCard[]; extra: HeroExtra | null }) {
  const [activeIndex, setActiveIndex] = useState(0)
  const active = items[activeIndex] ?? items[0]
  const viDescription = active ? extra?.descriptions[active.id] : undefined

  useEffect(() => {
    if (items.length < 2) return
    const timer = window.setInterval(() => setActiveIndex((index) => (index + 1) % items.length), 7000)
    return () => window.clearInterval(timer)
  }, [items.length])

  if (!active) return null
  return (
    <div className="popular-new-hero overflow-hidden rounded-2xl border border-line bg-chip text-ink shadow-sm">
      <div className="relative min-h-[320px] overflow-hidden sm:min-h-[340px]">
        {/* Đợt 17: ảnh nền mờ dùng bản 256 px (~40 KB thay vì ~196 KB) và chỉ hiện từ 640 px: trên điện thoại nó gần như
            không thấy (độ đậm 10 %) nhưng lại là phần tử LCP, vẽ muộn hơn ảnh bìa và tên truyện. lazy + ẩn = điện thoại không tải. */}
        {active.cover && <img src={active.cover.replace('.512.jpg', '.256.jpg')} alt="" aria-hidden loading="lazy" className="absolute inset-0 hidden h-full w-full scale-110 object-cover opacity-10 blur-2xl sm:block" />}
        <div className="absolute inset-0 bg-gradient-to-r from-chip via-chip/90 to-chip/65" />
        <div className="relative grid min-h-[320px] items-center gap-5 p-5 sm:min-h-[340px] sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-7 sm:p-6 lg:grid-cols-[180px_minmax(0,1fr)_240px]">
          <Link href={`/manga/${active.id}`} className="mx-auto block h-[220px] w-[155px] overflow-hidden rounded-xl border border-line shadow-md sm:h-[270px] sm:w-[190px]"><Cover item={active} priority /></Link>
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-[0.28em] text-accent-fg">Truyện mới nổi bật</p>
            <Link href={`/manga/${active.id}`} className="mt-3 block line-clamp-2 text-2xl font-bold leading-tight hover:text-accent-fg sm:text-4xl">{active.title}</Link>
            <div className="mt-3 flex max-h-14 flex-wrap gap-2 overflow-hidden">{active.tags.slice(0, 5).map((tag) => <span key={tag} className="rounded-md bg-chip px-2.5 py-1 text-xs font-semibold text-ink-2">{tagName(tag)}</span>)}</div>
            <p lang={viDescription ? 'vi' : undefined} title={viDescription ? 'Mô tả dịch máy từ MangaDex' : undefined} className="mt-4 line-clamp-3 max-w-2xl text-sm leading-6 text-ink-soft sm:text-base">{viDescription || active.description || 'Khám phá những bộ truyện mới đang được quan tâm trên MangaDex.'}</p>
            <p className="mt-4 text-sm italic text-muted">{active.author || 'MangaDex'}{active.year ? ` · ${active.year}` : ''}</p>
          </div>
          <HeroStats item={active} stats={extra?.stats[active.id]} />
        </div>
        <div className="absolute bottom-4 right-5 flex items-center gap-2 sm:right-8">{items.slice(0, 8).map((item, index) => <button key={item.id} type="button" aria-label={`Xem truyện nổi bật ${index + 1}`} aria-current={index === activeIndex} onClick={() => setActiveIndex(index)} className={`h-2 rounded-full transition-all ${index === activeIndex ? 'w-8 bg-white' : 'w-2 bg-white/40 hover:bg-white/70'}`} />)}</div>
      </div>
      <div className="flex gap-3 overflow-x-auto border-t border-line bg-surface p-3 [scrollbar-width:thin]">{items.slice(0, 8).map((item, index) => <button key={item.id} type="button" onClick={() => setActiveIndex(index)} className={`flex w-20 shrink-0 flex-col gap-1 text-left ${index === activeIndex ? 'opacity-100' : 'opacity-55 hover:opacity-90'}`}><span className="aspect-[3/4] overflow-hidden rounded-md"><Cover item={item} /></span><span className="truncate text-[11px] font-semibold text-ink">{item.title}</span></button>)}</div>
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

// Đợt 9A: khung trang chủ (đầu trang + khung chờ) dùng làm fallback của Suspense trong app/page.tsx,
// để HTML tĩnh đã có đầu trang và khung xám thay cho màn hình trống trong lúc tải JS.
export function MangaDexHomeShell() {
  return (
    <main className="mangadex-home min-h-screen bg-page text-ink">
      <ReadoraHeader sticky />
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-16 pt-5 sm:px-8"><div className="mt-6"><HomeSkeleton /></div></div>
    </main>
  )
}

// Hiện dữ liệu lần mở trước trong lúc làm mới, kể cả khi MangaDex đang phản hồi chậm.
const HOME_CACHE_KEY = 'readora-home-cache-v2'
const HOME_CACHE_MS = 24 * 60 * 60 * 1000
type HomeCache = { at: number; primary: HomePrimary; extra?: HomeExtra }
const readHomeCache = (): HomeCache | null => {
  try {
    const value = JSON.parse(localStorage.getItem(HOME_CACHE_KEY) || 'null') as HomeCache | null
    if (value && Date.now() - value.at < HOME_CACHE_MS && value.primary?.latest.length) return value
    const legacy = JSON.parse(localStorage.getItem('readora-home-cache-v1') || 'null') as { at: number; sections: HomePrimary & Omit<HomeExtra, 'top'>; top: TopLists } | null
    if (!legacy?.sections.latest.length || Date.now() - legacy.at >= HOME_CACHE_MS) return null
    const { popularNew, latest, recommended, recentlyAdded } = legacy.sections
    return { at: legacy.at, primary: { popularNew, latest }, extra: { recommended, recentlyAdded, top: legacy.top } }
  } catch { return null }
}
const writeHomeCache = (value: HomeCache) => {
  try { localStorage.setItem(HOME_CACHE_KEY, JSON.stringify(value)) } catch { /* đầy bộ nhớ: bỏ qua */ }
}

// Đợt 6B: trang chủ chia 2 cột từ màn hình rộng (≥1280 px): lưới truyện bên trái, bảng xếp hạng bên phải.
// Lưới 5 cột, 15 truyện; điện thoại 2 cột thì ẩn truyện thứ 15 cho chẵn hàng.
const GRID = 'grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 md:grid-cols-5 [&>*:nth-child(15)]:max-sm:hidden'
const HOME_GRID_COUNT = 15

export default function MangaDexHome({ initialPrimary = null }: { initialPrimary?: HomePrimary | null }) {
  // Đợt 17: dữ liệu máy chủ vẽ sẵn (≤ 5 phút) dùng ngay; vẫn tải bản mới ở dưới.
  const [primary, setPrimary] = useState<HomePrimary | null>(initialPrimary)
  const [extra, setExtra] = useState<HomeExtra | undefined>()
  const [extraLoading, setExtraLoading] = useState(true)
  const [recentChapters, setRecentChapters] = useState<Record<string, RecentChapter[]>>({})
  const [loading, setLoading] = useState(!initialPrimary)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const seeds = useRecommendSeeds()
  const [recommendation, setRecommendation] = useState<Recommendation | null>(null)
  const [fetchedHero, setFetchedHero] = useState<{ ids: string; value: HeroExtra } | null>(null)
  const heroIds = primary?.popularNew.slice(0, 10).map((item) => item.id).join(',') ?? ''
  // Đợt 17: trang chủ vẽ sẵn ở máy chủ rồi hydrate, nên chỉ đọc localStorage sau khi hydrate xong (tránh lệch HTML).
  const hydrated = useSyncExternalStore(subscribeNothing, () => true, () => false)
  const savedHero = useMemo(() => {
    if (!heroIds || !hydrated) return null
    try {
      const saved = JSON.parse(localStorage.getItem(HERO_CACHE_KEY) || 'null') as { at: number; ids: string; value: HeroExtra } | null
      return saved && saved.ids === heroIds ? saved : null
    } catch { return null }
  }, [heroIds, hydrated])
  const heroExtra = fetchedHero?.ids === heroIds ? fetchedHero.value : savedHero?.value ?? null

  useEffect(() => {
    // Bản nhớ quá 24 giờ thì vẫn hiện ngay, đồng thời tải lại lượt theo dõi/điểm mới.
    if (!heroIds || (savedHero && Date.now() - savedHero.at < 24 * 60 * 60 * 1000)) return
    const controller = new AbortController()
    fetch(`/api/mangadex?action=hero-extra&ids=${heroIds}`, { signal: controller.signal, priority: 'low' })
      .then((response) => (response.ok ? response.json() : null))
      .then((value: HeroExtra | null) => {
        if (controller.signal.aborted || !value?.descriptions) return
        setFetchedHero({ ids: heroIds, value })
        try { localStorage.setItem(HERO_CACHE_KEY, JSON.stringify({ at: Date.now(), ids: heroIds, value })) } catch { /* đầy bộ nhớ */ }
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [heroIds, savedHero])
  const [showRecommendations, setShowRecommendations] = useState(false)
  const watchRecommendations = useCallback((node: HTMLElement | null) => {
    if (node) return observeCover(node, () => setShowRecommendations(true))
  }, [])

  useEffect(() => {
    if (!showRecommendations) return
    const controller = new AbortController()
    const params = new URLSearchParams({ action: 'recommend', limit: String(HOME_GRID_COUNT) })
    if (seeds) params.set('seeds', seeds)
    fetch(`/api/mangadex?${params}`, { signal: controller.signal, priority: 'low' })
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => {
        if (!controller.signal.aborted && value?.manga?.length) setRecommendation({ key: seeds, mode: value.mode, basis: value.basis, taste: value.taste ?? [], manga: value.manga })
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [showRecommendations, seeds])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const load = async () => {
      const cached = readHomeCache()
      if (cached) {
        // Dữ liệu máy chủ mới hơn bản nhớ trên máy: chỉ lấy phần phụ (xếp hạng, đề xuất) từ bản nhớ.
        if (!initialPrimary) setPrimary(cached.primary)
        setExtra(cached.extra)
      }
      setLoading(!cached && !initialPrimary)
      setError('')
      setExtraLoading(true)
      let snapshot = cached
      let nextPrimary = cached?.primary
      try {
        const response = await fetch('/api/mangadex?action=home-primary', { signal })
        if (!response.ok) throw new Error('Không lấy được dữ liệu MangaDex')
        const data: { popularNew: MangaCard[] | null; latest: MangaCard[]; complete: boolean } = await response.json()
        if (signal.aborted) return
        const oldCovers = new Map(cached?.primary.latest.map((item) => [item.id, item.cover]))
        nextPrimary = {
          popularNew: data.popularNew ?? cached?.primary.popularNew ?? [],
          latest: data.latest.map((item) => ({ ...item, cover: item.cover ?? oldCovers.get(item.id) ?? null })),
        }
        setPrimary(nextPrimary)
        if (data.complete && nextPrimary.latest.length) {
          snapshot = { at: Date.now(), primary: nextPrimary, extra: cached?.extra }
          writeHomeCache(snapshot)
        }
      } catch {
        if (!signal.aborted && !cached) setError('Không lấy được danh sách truyện từ MangaDex.')
      } finally {
        if (!signal.aborted) setLoading(false)
      }
      if (signal.aborted || !nextPrimary) return
      const ids = nextPrimary.latest.slice(0, HOME_GRID_COUNT).filter((item) => (item.recentChapters?.length ?? 0) < 3).map((item) => item.id)
      if (ids.length) {
        void fetch(`/api/mangadex?action=recent-chapters&ids=${ids.join(',')}`, { signal, priority: 'low' })
          .then((response) => response.ok ? response.json() : null)
          .then((value) => {
            if (signal.aborted || !value?.chapters) return
            const chapters = { ...value.chapters } as Record<string, RecentChapter[]>
            for (const item of nextPrimary.latest) {
              if ((chapters[item.id]?.length ?? 0) <= (item.recentChapters?.length ?? 0)) delete chapters[item.id]
            }
            setRecentChapters(chapters)
          })
          .catch(() => undefined)
      }
      try {
        const response = await fetch('/api/mangadex?action=home-extra', { signal, priority: 'low' })
        if (!response.ok) return
        const data: HomeExtra = await response.json()
        if (signal.aborted) return
        setExtra(data)
        if (snapshot) writeHomeCache({ ...snapshot, extra: data })
      } catch { /* tiếp tục hiện phần chính và dữ liệu đã nhớ */ }
      finally { if (!signal.aborted) setExtraLoading(false) }
    }
    void load()
    return () => controller.abort()
    // initialPrimary chỉ dùng lúc mở trang; đổi retry mới tải lại.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [retry])

  // Trang chủ thật đã chạy: bỏ cờ ẩn của trang đọc (khi quay về trang chủ từ trang đọc trong cùng tab).
  useEffect(() => {
    if (!/[?&]reader=1(&|$)/.test(window.location.search)) document.documentElement.classList.remove('readora-reader-boot')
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

        {error && <div className="mt-6 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-800 dark:text-red-200">{error} <button type="button" onClick={() => setRetry((value) => value + 1)} className="ml-2 font-semibold underline">Thử lại</button></div>}
        {loading ? <div className="mt-6"><HomeSkeleton /></div> : primary && <>
          {primary.popularNew.length > 0 && <section aria-label="Truyện mới nổi bật" className="popular-new-section mt-6">
            <PopularNewHero items={primary.popularNew} extra={heroExtra} />
          </section>}

          <div className="mt-8 grid gap-x-8 gap-y-10 xl:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0">
              <section>
                <SectionTitle href="/titles/latest">Chương mới cập nhật</SectionTitle>
                <div className={GRID}>{primary.latest.slice(0, HOME_GRID_COUNT).map((item, index) => <MangaTile key={`${item.chapterId || item.id}-${index}`} item={{ ...item, recentChapters: recentChapters[item.id] ?? item.recentChapters }} badge={timeAgo(item.publishedAt) || undefined} showChapter home />)}</div>
                <MoreButton href="/titles/latest">Xem thêm truyện mới cập nhật</MoreButton>
              </section>

              {/* Dưới 1280 px: bảng xếp hạng nằm giữa hai lưới truyện. */}
              <div className="mt-10 xl:hidden"><TopRanking top={extra?.top ?? emptyTop} loading={extraLoading} /></div>

              <section className="mt-10" ref={watchRecommendations}>
                <SectionTitle href="/titles/recommended">{recommendation?.mode === 'personal' ? 'Đề xuất cho bạn' : recommendation ? 'Đang thịnh hành' : 'Đề xuất cho bạn'}</SectionTitle>
                <p className="-mt-1 mb-4 flex items-start gap-1.5 text-sm text-muted">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-accent-fg" />
                  {recommendation?.mode === 'personal'
                    ? <span>Chọn theo gu của bạn{recommendation.taste.length ? <>: <b className="font-semibold text-ink-2">{recommendation.taste.join(' · ')}</b></> : ''}. Tính từ truyện bạn theo dõi và đã đọc trên máy này, bỏ truyện bạn đã có.</span>
                    : recommendation?.basis === 'growth'
                      ? <span>Tăng lượt theo dõi nhanh nhất trên MangaDex 1–3 ngày qua (truyện mới được ưu tiên). Đọc hoặc theo dõi vài truyện để nhận đề xuất theo gu.</span>
                      : <span>Theo dõi nhiều nhất trong các truyện có chương mới 30 ngày qua. Đọc hoặc theo dõi vài truyện để nhận đề xuất theo gu.</span>}
                </p>
                <div className={GRID}>{(recommendation?.manga ?? extra?.recommended ?? []).slice(0, HOME_GRID_COUNT).map((item) => <MangaTile key={item.id} item={item} home />)}</div>
                <MoreButton href="/titles/recommended">Xem thêm truyện nhiều người theo dõi</MoreButton>
              </section>
            </div>
            <aside className="hidden space-y-6 xl:block">
              <TopRanking top={extra?.top ?? emptyTop} loading={extraLoading} />
              <NewlyAdded items={extra?.recentlyAdded ?? []} />
              <FeaturedGenres />
            </aside>
          </div>
        </>}
      </div>
    </main>
  )
}
