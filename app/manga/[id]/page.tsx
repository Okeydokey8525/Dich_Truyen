'use client'

import Link from 'next/link'
import { ArrowRight, Bell, BookOpen, LoaderCircle, RefreshCw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import ReadoraHeader from '@/components/ReadoraHeaderWithSources'
import MangaDescription from '@/components/MangaDescription'
import { languageName, statusName, tagName } from '@/lib/viLabels'

type Chapter = { id: string; chapter: string; title: string; volume: string | null; language: string | null; pages: number; url?: string }
type Manga = { id: string; title: string; description: string; cover: string | null; tags: string[]; year: number | null; status: string | null; source?: string; sourceUrl?: string }

export default function MangaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const [manga, setManga] = useState<Manga | null>(null)
  const [chapters, setChapters] = useState<Chapter[]>([])
  const [chapterCount, setChapterCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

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

  if (loading) return <main className="flex min-h-screen items-center justify-center bg-[#151515] text-zinc-400"><LoaderCircle className="mr-2 h-5 w-5 animate-spin" />Đang tải...</main>
  if (error || !manga) return <main className="min-h-screen bg-[#151515] p-8 text-red-300">{error || 'Không tìm thấy truyện'}</main>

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
    <main className="min-h-screen bg-[#151515] text-[#d7d7d7]">
      <div className="mx-auto w-full max-w-[1440px] px-4 pb-16 sm:px-8">
        <ReadoraHeader />

        <section className="grid gap-8 sm:grid-cols-[240px_1fr] lg:grid-cols-[240px_1fr]">
          <div className="mx-auto h-fit w-full max-w-[240px] self-start overflow-hidden rounded-xl bg-[#222] shadow-lg shadow-black/20 sm:mx-0">
            {manga.cover ? <img src={manga.cover} alt={manga.title} className="aspect-[3/4] w-full object-cover" /> : <div className="flex aspect-[3/4] items-center justify-center text-zinc-600">Chưa có ảnh bìa</div>}
          </div>
          <div className="self-center">
            <p className="text-sm uppercase tracking-[0.25em] text-zinc-500">{manga.source === 'rawkuma' ? 'Truyện từ Rawkuma' : 'Truyện từ MangaDex'}</p>
            <h1 className="mt-3 text-4xl font-black leading-tight text-zinc-100 sm:text-5xl">{manga.title}</h1>
            <div className="mt-4 flex flex-wrap gap-2">{manga.tags.map((tag) => <span key={tag} className="rounded-full bg-[#292929] px-3 py-1 text-xs text-zinc-300">{tagName(tag)}</span>)}</div>
          </div>
          <div className="sm:col-span-2">
            <MangaDescription text={manga.description} />
            <p className="mt-5 text-sm text-zinc-500">{statusName(manga.status)}{manga.year ? ` · năm ${manga.year}` : ''} · {chapterCount} chương</p>
          </div>
        </section>

        {chapters.length > 0 && <div className="mt-6 flex flex-wrap gap-3">
          <Link href={readerHref(chapters[0], 0)} className="rounded-lg bg-[#8d89d8] px-5 py-3 text-sm font-bold text-[#171717] transition hover:bg-[#aaa6ed]">Đọc chương mới nhất</Link>
          <Link href={readerHref(chapters[chapters.length - 1], chapters.length - 1)} className="rounded-lg border border-zinc-700 bg-[#242424] px-5 py-3 text-sm font-bold text-zinc-100 transition hover:border-[#8d89d8] hover:text-white">Đọc chương đầu tiên</Link>
        </div>}

        <section className="mt-12">
          <h2 className="mb-4 text-2xl font-black text-zinc-100">Danh sách chương</h2>
          <div className="overflow-hidden rounded-xl border border-zinc-800 bg-[#191919]">
            {chapters.length === 0 ? <div className="p-5 text-sm text-zinc-500">Chưa có chương đọc được.</div> : chapters.map((chapter, chapterIndex) => { const previous = chapters[chapterIndex + 1]; const next = chapters[chapterIndex - 1]; const chapterUrl = chapter.url || `https://mangadex.org/chapter/${chapter.id}`; const readerQuery = `reader=1&manga=${encodeURIComponent(manga.id)}&chapter=${encodeURIComponent(chapter.chapter)}&title=${encodeURIComponent(chapter.title || '')}&url=${encodeURIComponent(chapterUrl)}${previous ? `&prevId=${encodeURIComponent(previous.id)}&prevChapter=${encodeURIComponent(previous.chapter)}&prevTitle=${encodeURIComponent(previous.title || '')}` : ''}${next ? `&nextId=${encodeURIComponent(next.id)}&nextChapter=${encodeURIComponent(next.chapter)}&nextTitle=${encodeURIComponent(next.title || '')}` : ''}`; return <Link key={chapter.id} href={`/?${readerQuery}`} className="flex items-center justify-between gap-4 border-b border-zinc-800 px-4 py-4 transition last:border-0 hover:bg-[#242424] sm:px-5"><span className="min-w-0"><span className="block font-bold text-zinc-200">Chương {chapter.chapter}</span>{chapter.title && <span className="mt-1 block text-sm text-zinc-500">{chapter.title}</span>}</span><span className="shrink-0 text-xs text-zinc-600">{languageName(chapter.language)}{chapter.pages ? ` · ${chapter.pages} trang` : ''}</span></Link> })}
          </div>
        </section>
      </div>
    </main>
  )
}


