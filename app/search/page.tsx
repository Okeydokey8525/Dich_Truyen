'use client'

import Link from 'next/link'
import { Check, Search, SlidersHorizontal, X } from 'lucide-react'
import { Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import ReadoraHeader from '@/components/ReadoraHeaderWithSources'
import { MangaTile, type MangaCard } from '@/components/MangaDexHome'
import { GENRE_GROUPS, GENRES } from '@/lib/genres'

// Đợt 6C: tìm nâng cao. Bộ lọc nằm trên URL (/search?q=&genres=&exclude=&status=&origin=&sort=&page=)
// nên chia sẻ link hoặc bấm Quay lại vẫn giữ nguyên kết quả.
type Filters = { q: string; genres: string[]; exclude: string[]; status: string[]; origin: string[]; sort: string }

const STATUS_OPTIONS = [
  { value: 'ongoing', label: 'Đang ra' },
  { value: 'completed', label: 'Hoàn thành' },
  { value: 'hiatus', label: 'Tạm ngưng' },
  { value: 'cancelled', label: 'Đã hủy' },
]
const ORIGIN_OPTIONS = [
  { value: 'ja', label: 'Manga · Nhật' },
  { value: 'ko', label: 'Manhwa · Hàn' },
  { value: 'zh', label: 'Manhua · Trung' },
]
const SORT_OPTIONS = [
  { value: 'relevance', label: 'Phù hợp nhất' },
  { value: 'latest', label: 'Mới cập nhật' },
  { value: 'popular', label: 'Theo dõi nhiều' },
  { value: 'rating', label: 'Đánh giá cao' },
  { value: 'newest', label: 'Truyện mới thêm' },
]

const splitParam = (value: string | null) => (value || '').split(',').map((item) => item.trim()).filter(Boolean)
const readFilters = (params: URLSearchParams): Filters => ({
  q: params.get('q')?.trim() || '',
  genres: splitParam(params.get('genres')),
  exclude: splitParam(params.get('exclude')),
  status: splitParam(params.get('status')),
  origin: splitParam(params.get('origin')),
  sort: params.get('sort') || '',
})
const filtersToParams = (filters: Filters, page = 0) => {
  const params = new URLSearchParams()
  if (filters.q.trim()) params.set('q', filters.q.trim())
  if (filters.genres.length) params.set('genres', filters.genres.join(','))
  if (filters.exclude.length) params.set('exclude', filters.exclude.join(','))
  if (filters.status.length) params.set('status', filters.status.join(','))
  if (filters.origin.length) params.set('origin', filters.origin.join(','))
  if (filters.sort) params.set('sort', filters.sort)
  if (page > 0) params.set('page', String(page))
  return params
}
const countFilters = (filters: Filters) => filters.genres.length + filters.exclude.length + filters.status.length + filters.origin.length

const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((item) => item !== value) : [...list, value])

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={`rounded-full border px-3 py-1.5 text-sm font-medium ${active ? 'border-accent bg-accent text-white' : 'border-line-strong bg-surface text-ink-2 hover:border-accent-line hover:text-accent-fg'}`}>{children}</button>
}

// Bảng bộ lọc: giữ bản nháp riêng, chỉ đổi URL khi bấm "Tìm truyện".
function FilterPanel({ initial, onApply }: { initial: Filters; onApply: (filters: Filters) => void }) {
  const [draft, setDraft] = useState<Filters>(initial)
  const [openOnPhone, setOpenOnPhone] = useState(countFilters(initial) > 0 || !initial.q)
  const selected = countFilters(draft)

  // Bấm thể loại: chưa chọn → có (✓) → loại trừ (✕) → bỏ. Đối tượng chỉ có "có".
  const cycleGenre = (slug: string, canExclude: boolean) => setDraft((current) => {
    if (current.genres.includes(slug)) {
      return { ...current, genres: current.genres.filter((item) => item !== slug), exclude: canExclude ? [...current.exclude, slug] : current.exclude }
    }
    if (current.exclude.includes(slug)) return { ...current, exclude: current.exclude.filter((item) => item !== slug) }
    return { ...current, genres: [...current.genres, slug] }
  })

  return (
    <form role="search" aria-label="Tìm nâng cao" onSubmit={(event) => { event.preventDefault(); onApply(draft) }} className="rounded-xl border border-line bg-surface p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="advanced-q" className="sr-only">Tên truyện</label>
        <input id="advanced-q" value={draft.q} onChange={(event) => setDraft({ ...draft, q: event.target.value })} placeholder="Tên truyện (có thể để trống)" className="h-11 w-full min-w-0 shrink-0 rounded-lg border sm:w-auto sm:flex-1 border-line-strong bg-surface-2 px-4 text-[15px] outline-none placeholder:text-muted-2 focus:border-accent" />
        <label className="flex h-11 items-center gap-2 rounded-lg border border-line-strong bg-surface-2 pl-3 text-sm text-muted">
          Sắp xếp
          <select value={draft.sort || (draft.q.trim() ? 'relevance' : 'latest')} onChange={(event) => setDraft({ ...draft, sort: event.target.value })} className="h-full rounded-r-lg bg-transparent pr-2 font-semibold text-ink outline-none">
            {SORT_OPTIONS.map((option) => <option key={option.value} value={option.value} disabled={option.value === 'relevance' && !draft.q.trim()}>{option.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setOpenOnPhone((value) => !value)} aria-expanded={openOnPhone} className="flex h-11 items-center justify-center gap-2 rounded-lg border border-line-strong px-4 text-sm font-semibold text-ink sm:hidden">
          <SlidersHorizontal className="h-4 w-4" />Bộ lọc{selected ? ` (${selected})` : ''}
        </button>
      </div>

      <div className={`${openOnPhone ? 'block' : 'hidden'} sm:block`}>
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          <fieldset>
            <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-2">Tình trạng</legend>
            <div className="flex flex-wrap gap-2">{STATUS_OPTIONS.map((option) => <Chip key={option.value} active={draft.status.includes(option.value)} onClick={() => setDraft({ ...draft, status: toggle(draft.status, option.value) })}>{option.label}</Chip>)}</div>
          </fieldset>
          <fieldset>
            <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-2">Nước</legend>
            <div className="flex flex-wrap gap-2">{ORIGIN_OPTIONS.map((option) => <Chip key={option.value} active={draft.origin.includes(option.value)} onClick={() => setDraft({ ...draft, origin: toggle(draft.origin, option.value) })}>{option.label}</Chip>)}</div>
          </fieldset>
        </div>

        <p className="mt-5 text-xs text-muted">Bấm thể loại một lần để <b className="text-accent-fg">chọn ✓</b> (truyện phải có tất cả thể loại đã chọn), bấm lần nữa để <b className="text-red-700 dark:text-red-300">loại trừ ✕</b>, lần thứ ba để bỏ.</p>
        {GENRE_GROUPS.map((group) => (
          <fieldset key={group.id} className="mt-4">
            <legend className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-2">{group.label}</legend>
            <div className="flex flex-wrap gap-2">
              {GENRES.filter((genre) => genre.group === group.id).map((genre) => {
                const included = draft.genres.includes(genre.slug)
                const excluded = draft.exclude.includes(genre.slug)
                const state = included ? 'đang chọn' : excluded ? 'đang loại trừ' : 'chưa chọn'
                return (
                  <button key={genre.slug} type="button" onClick={() => cycleGenre(genre.slug, Boolean(genre.tagId))} aria-label={`${genre.name}: ${state}`}
                    className={`flex items-center gap-1 rounded-full border px-3 py-1.5 text-sm ${included ? 'border-accent bg-accent font-semibold text-white' : excluded ? 'border-red-300 bg-red-50 font-semibold text-red-700 line-through dark:border-red-800 dark:bg-red-950/50 dark:text-red-300' : 'border-line-strong bg-surface text-ink-2 hover:border-accent-line hover:text-accent-fg'}`}>
                    {included && <Check className="h-3.5 w-3.5" aria-hidden />}{excluded && <X className="h-3.5 w-3.5" aria-hidden />}{genre.name}
                  </button>
                )
              })}
            </div>
          </fieldset>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" className="flex h-11 items-center gap-2 rounded-lg bg-accent px-6 text-[15px] font-bold text-white hover:bg-accent-strong"><Search className="h-4 w-4" />Tìm truyện</button>
        {(selected > 0 || draft.q || draft.sort) && <button type="button" onClick={() => setDraft({ q: '', genres: [], exclude: [], status: [], origin: [], sort: '' })} className="h-11 rounded-lg border border-line-strong px-4 text-sm font-semibold text-ink-soft hover:bg-surface-2">Xóa bộ lọc</button>}
      </div>
    </form>
  )
}

function SearchContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const paramsKey = searchParams.toString()
  const filters = readFilters(new URLSearchParams(paramsKey))
  const page = Math.max(0, Number.parseInt(searchParams.get('page') || '0', 10) || 0)
  const active = Boolean(filters.q || countFilters(filters) || filters.sort)
  // Kết quả gắn với khóa yêu cầu (URL): khóa khác khóa hiện tại = đang tải, không cần setState trong effect.
  const [response, setResponse] = useState<{ key: string; results: MangaCard[]; pageCount: number; total: number; error: string; translatedQuery?: string | null } | null>(null)
  const current = response?.key === paramsKey ? response : null
  const loading = active && !current
  const results = current?.results ?? []
  const pageCount = current?.pageCount ?? 0
  const total = current && !current.error ? current.total : null
  const error = current?.error ?? ''

  useEffect(() => {
    let cancelled = false
    const requested = readFilters(new URLSearchParams(paramsKey))
    // Chưa có từ khóa/bộ lọc thì không gọi API.
    if (!requested.q && !countFilters(requested) && !requested.sort) return
    const apiParams = filtersToParams(requested, page)
    apiParams.set('action', 'search')
    apiParams.set('page', String(page))
    fetch(`/api/mangadex?${apiParams}`)
      .then(async (result) => {
        const data = await result.json()
        if (!result.ok) throw new Error(data.error || 'Không tìm được truyện')
        if (!cancelled) setResponse({ key: paramsKey, results: Array.isArray(data.manga) ? data.manga : [], pageCount: typeof data.pageCount === 'number' ? data.pageCount : 0, total: typeof data.total === 'number' ? data.total : 0, error: '', translatedQuery: typeof data.translatedQuery === 'string' ? data.translatedQuery : null })
      })
      .catch((reason) => {
        if (!cancelled) setResponse({ key: paramsKey, results: [], pageCount: 0, total: 0, error: reason instanceof Error ? reason.message : 'Không tìm được truyện' })
      })
    return () => { cancelled = true }
  }, [page, paramsKey])

  const pageHref = (target: number) => `/search?${filtersToParams(filters, target)}`
  const genreName = (slug: string) => GENRES.find((genre) => genre.slug === slug)?.name ?? slug

  return (
    <main className="min-h-screen bg-page text-ink">
      <ReadoraHeader initialQuery={filters.q} />
      <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 pb-20 sm:px-8">
        <div className="mb-5 flex items-center gap-3"><Search className="h-6 w-6 text-accent-fg" /><h1 className="text-3xl font-bold">Tìm truyện</h1></div>
        {/* key: khi URL đổi (bấm Quay lại, bấm link thể loại) bảng lọc lấy lại giá trị từ URL. */}
        <FilterPanel key={paramsKey} initial={filters} onApply={(next) => router.push(`/search?${filtersToParams(next)}`)} />

        <section aria-live="polite" className="mt-8">
          {active && !loading && !error && total !== null && (
            <p className="text-ink-soft">
              Tìm thấy <b className="text-ink">{total.toLocaleString('vi-VN')}</b> truyện
              {filters.q && <> cho “<span className="text-ink">{filters.q}</span>”</>}
              {filters.genres.length > 0 && <> · có {filters.genres.map(genreName).join(', ')}</>}
              {filters.exclude.length > 0 && <> · không có {filters.exclude.map(genreName).join(', ')}</>}
            </p>
          )}
          {active && !loading && !error && current?.translatedQuery && (
            <p className="mt-1 text-sm text-muted">Đã tìm thêm bằng tiếng Anh: “<span className="text-ink-2">{current.translatedQuery}</span>” (dịch máy từ khóa của bạn).</p>
          )}
          {!active && <p className="text-ink-soft">Nhập tên truyện hoặc chọn bộ lọc rồi bấm “Tìm truyện”.</p>}
          {loading && <p className="text-ink-soft">Đang tìm...</p>}
          {error && <p className="text-red-700 dark:text-red-300">{error}</p>}
          {!loading && !error && active && results.length === 0 && total !== null && <p className="mt-2 text-ink-soft">Không có truyện phù hợp trên MangaDex. Thử bỏ bớt bộ lọc.</p>}
          <div className="mt-5 grid grid-cols-2 gap-x-3.5 gap-y-5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">{active && results.map((item) => <MangaTile key={item.id} item={item} />)}</div>
          {active && pageCount > 1 && <nav className="mt-10 flex flex-wrap items-center justify-center gap-2" aria-label="Phân trang tìm kiếm"><Link href={pageHref(Math.max(0, page - 1))} aria-disabled={page === 0} className={`rounded-lg px-4 py-2 text-sm ${page === 0 ? 'pointer-events-none bg-chip text-muted-2' : 'bg-chip text-ink hover:bg-line'}`}>Trước</Link>{Array.from({ length: Math.min(pageCount, 7) }, (_, index) => { const pageNumber = pageCount <= 7 ? index : Math.min(Math.max(page - 3, 0), pageCount - 7) + index; return <Link key={pageNumber} href={pageHref(pageNumber)} aria-current={pageNumber === page ? 'page' : undefined} className={`rounded-lg px-3 py-2 text-sm ${pageNumber === page ? 'bg-accent text-white' : 'bg-chip text-ink-2 hover:bg-line'}`}>{pageNumber + 1}</Link> })}<Link href={pageHref(Math.min(pageCount - 1, page + 1))} aria-disabled={page >= pageCount - 1} className={`rounded-lg px-4 py-2 text-sm ${page >= pageCount - 1 ? 'pointer-events-none bg-chip text-muted-2' : 'bg-chip text-ink hover:bg-line'}`}>Sau</Link></nav>}
        </section>
      </div>
    </main>
  )
}

export default function SearchPage() {
  return <Suspense fallback={<main className="min-h-screen bg-page" />}><SearchContent /></Suspense>
}
