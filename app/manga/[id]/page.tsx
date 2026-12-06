'use client'

import Link from 'next/link'
import { Bell, BellRing, LoaderCircle, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import ReadoraHeader from '@/components/ReadoraHeaderWithSources'
import MangaDescription from '@/components/MangaDescription'
import { languageName, statusName, tagName } from '@/lib/viLabels'
import { chapterKeys, resumeHref, setFollow, useLibrary } from '@/lib/library'

type Chapter = { id: string; chapter: string; title: string; volume: string | null; language: string | null; pages: number; url?: string }
type Manga = { id: string; title: string; description: string; cover: string | null; tags: string[]; year: number | null; status: string | null; source?: string; sourceUrl?: string }

export default function MangaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [manga, setManga] = useState<Manga | null>(null)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [chapterCount, setChapterCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // Đợt 5B: tủ truyện trên máy (theo dõi, đọc tiếp, chương đã đọc) + ô tìm chương.
  const library = useLibrary()
  const [chapterQuery, setChapterQuery] = useState('')
  const visibleChapters = useMemo(() => {
    const query = chapterQuery.trim().toLowerCase().replace(/^(chương|chuong|chap|ch\.?)\s*/i, '')
    const indexed = chapters.map((chapter, index) => ({ chapter, index }))
    if (!query) return indexed
    return indexed.filter(({ chapter }) => chapter.chapter.toLowerCase() === query || chapter.chapter.toLowerCase().startsWith(`${query}.`) || chapter.title.toLowerCase().includes(query))
  }, [chapters, chapterQuery])

  useEffect(() => {
    void (async () => {
      const { id } = await params
      try {
        const isRawkuma = id.startsWith('rawkuma_') || !/^[0-9a-f-]{36}$/i.test(id)
        const rawkumaSlug = id.startsWith('rawkuma_') ? id.slice('rawkuma_'.length) : id
        const response = await fetch(isRawkuma
          ? `/api/rawkuma?action=detail&slug=${encodeURIComponent(rawkumaSlug)}`
          : `/api/mangadex?action=detail&id=${encodeURIComponent(id)}`)
        const data = await response.json()
        if (!response.ok) throw new Error(data.error || 'Không lấy được thông tin truyện')
        setManga(data.manga)
        setChapters(data.chapters || [])
        setChapterCount(data.chapterCount || data.chapters?.length || 0)
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'Không lấy được thông tin truyện')
      } finally {
        setLoading(false)
      }
    })()
  }, [params])

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-[#eef0f4] text-[#4a5060]"><LoaderCircle className="mr-2 h-5 w-5 animate-spin" />Đang tải...</main>
  if (error || !manga) return <main className="min-h-screen bg-[#eef0f4] p-8 text-red-700">{error || 'Không tìm thấy truyện'}</main>

  const history = library.history[manga.id]
  const followed = Boolean(library.follows[manga.id])
  const readKeys = new Set(library.read[manga.id] ?? [])
  const secondaryButton = 'rounded-lg border border-[#d3d7e2] bg-white px-5 py-3 text-sm font-bold text-[#1f2330] transition hover:border-[#4b43c9] hover:text-[#4b43c9]'
  const primaryButton = 'rounded-lg bg-[#4b43c9] px-5 py-3 text-sm font-bold text-white transition hover:bg-[#3b34a8]'

  const readerHref = (chapter: Chapter, chapterIndex: number) => {
    const previous = chapters[chapterIndex + 1]
    const next = chapters[chapterIndex - 1]
    const params = new URLSearchParams({
      reader: '1',
      manga: manga.id,
      chapter: chapter.chapter,
      title: chapter.title || '',
      url: chapter.url || 'https://mangadex.org/chapter/' + chapter.id,
    })
    if (previous) {
      params.set('prevId', previous.id)
      params.set('prevChapter', previous.chapter)
      params.set('prevTitle', previous.title || '')
    }
    if (next) {
      params.set('nextId', next.id)
      params.set('nextChapter', next.chapter)
      params.set('nextTitle', next.title || '')
    }
    return '/?' + params.toString()
  }

  return (
    <main className="min-h-screen bg-[#eef0f4] text-[#1f2330]">
      <ReadoraHeader />
      <div className="mx-auto w-full max-w-[1440px] px-4 pt-6 pb-16 sm:px-8">

        <section className="grid gap-8 sm:grid-cols-[240px_1fr] lg:grid-cols-[240px_1fr]">
          <div className="mx-auto h-fit w-full max-w-[240px] self-start overflow-hidden rounded-xl bg-white shadow-lg shadow-black/10 sm:mx-0">
            {manga.cover ? <img src={manga.cover} alt={manga.title} className="aspect-[3/4] w-full object-cover" /> : <div className="flex aspect-[3/4] items-center justify-center text-[#6b7180]">Chưa có ảnh bìa</div>}
          </div>
          <div className="self-center">
            <p className="text-sm uppercase tracking-[0.25em] text-[#5b6170]">{manga.source === 'rawkuma' ? 'Truyện từ Rawkuma' : 'Truyện từ MangaDex'}</p>
            <h1 className="mt-3 text-4xl font-black leading-tight text-[#1f2330] sm:text-5xl">{manga.title}</h1>
            <div className="mt-4 flex flex-wrap gap-2">{manga.tags.map((tag) => <span key={tag} className="rounded-full bg-white px-3 py-1 text-xs text-[#2f3440]">{tagName(tag)}</span>)}</div>
          </div>
          <div className="sm:col-span-2">
            <MangaDescription text={manga.description} />
            <p className="mt-5 text-sm text-[#5b6170]">{statusName(manga.status)}{manga.year ? ` · năm ${manga.year}` : ''} · {chapterCount} chương</p>
          </div>
        </section>

        <div className="mt-6 flex flex-wrap gap-3">
          {history && <Link href={resumeHref(history)} className={primaryButton}>Đọc tiếp chương {history.chapter}{history.page > 1 ? ` · trang ${history.page}` : ''}</Link>}
          {chapters.length > 0 && <>
            <Link href={readerHref(chapters[0], 0)} className={history ? secondaryButton : primaryButton}>Đọc chương mới nhất</Link>
            <Link href={readerHref(chapters[chapters.length - 1], chapters.length - 1)} className={secondaryButton}>Đọc chương đầu tiên</Link>
          </>}
          <button type="button" aria-pressed={followed} onClick={() => setFollow({ mangaId: manga.id, title: manga.title, cover: manga.cover }, !followed)} className={`${secondaryButton} inline-flex items-center gap-2 ${followed ? 'border-[#4b43c9] text-[#4b43c9]' : ''}`}>
            {followed ? <BellRing className="h-4 w-4" /> : <Bell className="h-4 w-4" />}{followed ? 'Đang theo dõi' : 'Theo dõi'}
          </button>
        </div>

        <section className="mt-12">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-black text-[#1f2330]">Danh sách chương</h2>
            {chapters.length > 10 && <label className="flex h-10 w-full items-center gap-2 rounded-lg bg-white px-3 text-sm sm:w-64"><Search className="h-4 w-4 shrink-0 text-[#5b6170]" /><input value={chapterQuery} onChange={(event) => setChapterQuery(event.target.value)} inputMode="search" placeholder="Tìm chương, ví dụ 12" aria-label="Tìm chương" className="min-w-0 flex-1 bg-transparent text-[#1f2330] outline-none placeholder:text-[#6b7180]" /></label>}
          </div>
          <div className="overflow-hidden rounded-xl border border-[#dfe2ea] bg-white">
            {chapters.length === 0 ? <div className="p-5 text-sm text-[#5b6170]">Chưa có chương đọc được.</div> : visibleChapters.length === 0 ? <div className="p-5 text-sm text-[#5b6170]">Không có chương nào khớp “{chapterQuery}”.</div> : visibleChapters.map(({ chapter, index: chapterIndex }) => {
              const isCurrent = history?.chapter === chapter.chapter && (!history.chapterUrl.includes('/chapter/') || history.chapterUrl.endsWith(chapter.id))
              const isRead = chapterKeys(chapter.id, chapter.chapter).some((key) => readKeys.has(key))
              return <Link key={chapter.id} href={isCurrent && history ? resumeHref(history) : readerHref(chapter, chapterIndex)} className="flex items-center justify-between gap-4 border-b border-[#dfe2ea] px-4 py-4 transition last:border-0 hover:bg-[#f6f7fa] sm:px-5">
                <span className="min-w-0">
                  <span className={`block font-bold ${isRead && !isCurrent ? 'text-[#5b6170]' : 'text-[#1f2330]'}`}>Chương {chapter.chapter}{isCurrent ? <span className="ml-2 rounded bg-[#ecebfb] px-1.5 py-0.5 text-[11px] font-semibold text-[#4b43c9]">Đang đọc · trang {history.page}/{history.pageCount}</span> : isRead ? <span className="ml-2 text-[11px] font-semibold text-[#6b7180]">Đã đọc</span> : null}</span>
                  {chapter.title && <span className="mt-1 block text-sm text-[#5b6170]">{chapter.title}</span>}
                </span>
                <span className="shrink-0 text-xs text-[#6b7180]">{languageName(chapter.language)}{chapter.pages ? ` · ${chapter.pages} trang` : ''}</span>
              </Link>
            })}
          </div>
        </section>
      </div>
    </main>
  )
}


