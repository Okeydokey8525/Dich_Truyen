import { ChevronDown, ChevronLeft, ChevronRight, LoaderCircle, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import LanguageSelector from '@/components/LanguageSelector'
import { sourceLanguageOptions, targetLanguageOptions } from '@/components/UploadPanel'

type ChapterOption = { id: string; chapter: string; title: string }

type Props = {
  mangaUrl: string
  onMangaUrlChange: (value: string) => void
  onFetch: () => void
  chapterList?: ChapterOption[]
  onChapterSelect?: (chapter: ChapterOption) => void
  isFetching: boolean
  isTextMode: boolean
  sourceLanguage: string
  targetLanguage: string
  onSourceLanguageChange: (value: string) => void
  onTargetLanguageChange: (value: string) => void
  theme: 'dark' | 'light'
  onPreviousPage: () => void
  onNextPage: () => void
  manualScanEnabled: boolean
  onManualScanToggle: (value: boolean) => void
  mergeImagesEnabled: boolean
  onMergeImagesToggle: (value: boolean) => void
}

export default function ChapterImageControlBar({
  mangaUrl, onMangaUrlChange, onFetch, chapterList = [], onChapterSelect,
  isFetching, isTextMode, sourceLanguage, targetLanguage,
  onSourceLanguageChange, onTargetLanguageChange, theme, onPreviousPage, onNextPage,
  manualScanEnabled, onManualScanToggle, mergeImagesEnabled, onMergeImagesToggle,
}: Props) {
  const dark = theme === 'dark'
  const [visible, setVisible] = useState(true)
  const [urlExpanded, setUrlExpanded] = useState(false)
  const [chapterMenuOpen, setChapterMenuOpen] = useState(false)
  const field = dark ? 'border-zinc-700 bg-zinc-900 text-white' : 'border-zinc-300 bg-white text-zinc-900'
  const button = dark ? 'border border-white bg-white text-black hover:bg-zinc-200' : 'border border-black bg-black text-white hover:bg-zinc-800'
  const arrows = 'inline-flex h-10 w-12 items-center justify-center rounded-xl transition disabled:opacity-40 ' + button
  const currentChapterId = mangaUrl.match(/\/chapter\/([0-9a-f-]{36})/i)?.[1] || ''
  const hasChapterMenu = chapterList.length > 0 && !isTextMode

  useEffect(() => {
    let lastScrollY = window.scrollY
    const onScroll = () => {
      const current = window.scrollY
      if (Math.abs(current - lastScrollY) >= 8) setVisible(current < lastScrollY || current < 32)
      lastScrollY = current
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const selectChapter = (id: string) => {
    const chapter = chapterList.find((item) => item.id === id)
    if (chapter) onChapterSelect?.(chapter)
  }

  const container = 'fixed inset-x-2 bottom-2 z-50 mx-auto rounded-2xl border p-2 shadow-2xl backdrop-blur-xl transition-all duration-200 sm:inset-x-4 sm:bottom-4 sm:p-3 ' + (hasChapterMenu ? 'sm:max-w-[50vw]' : 'max-w-[1180px]') + ' ' + (visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-[calc(100%+1rem)] opacity-0') + ' ' + (dark ? 'border-zinc-700/80 bg-zinc-950/90 shadow-black/50' : 'border-zinc-300 bg-white/95 shadow-zinc-400/30')

  return (
    <div className={container}>
      <div className={'relative flex min-w-0 flex-wrap items-end justify-center gap-2 ' + (hasChapterMenu ? 'h-10' : '')}>
        <div className={'flex min-w-0 items-end gap-2 sm:flex-none ' + (hasChapterMenu ? 'absolute left-1/2 z-20 w-[58%] -translate-x-1/2 sm:w-[320px]' : urlExpanded ? 'w-full sm:w-[24rem]' : 'w-full sm:w-10')}>
          {!hasChapterMenu && <button type="button" onClick={() => setUrlExpanded((value) => !value)} aria-label="Mở rộng ô URL" className={'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ' + button}><Search className="h-4 w-4" /></button>}
          {hasChapterMenu ? (
            <div className="relative min-w-0 flex-1">
              <button type="button" onClick={() => setChapterMenuOpen((open) => !open)} aria-expanded={chapterMenuOpen} aria-label="Chọn chương" className={'flex h-10 w-full items-center justify-between rounded-xl border px-3 text-left text-sm outline-none ' + field}>
                <span className="min-w-0 truncate">{chapterList.find((chapter) => chapter.id === currentChapterId)?.chapter ? 'Chương ' + chapterList.find((chapter) => chapter.id === currentChapterId)?.chapter + (chapterList.find((chapter) => chapter.id === currentChapterId)?.title ? ' — ' + chapterList.find((chapter) => chapter.id === currentChapterId)?.title : '') : 'Chọn chương'}</span>
                <ChevronDown className="ml-2 h-4 w-4 shrink-0 text-zinc-400" />
              </button>
              {chapterMenuOpen && <div className={'absolute bottom-full left-0 right-0 z-[60] mb-1 max-h-64 overflow-y-auto rounded-xl border p-1 shadow-2xl ' + (dark ? 'border-zinc-700 bg-zinc-950' : 'border-zinc-300 bg-white')}>
                {chapterList.map((chapter) => <button key={chapter.id} type="button" onClick={() => { selectChapter(chapter.id); setChapterMenuOpen(false) }} className={'block w-full truncate rounded-lg px-3 py-2 text-left text-sm ' + (chapter.id === currentChapterId ? (dark ? 'bg-zinc-700 text-white' : 'bg-zinc-200 text-black') : (dark ? 'text-zinc-200 hover:bg-zinc-800' : 'text-zinc-800 hover:bg-zinc-100'))}>Chương {chapter.chapter}{chapter.title ? ' — ' + chapter.title : ''}</button>)}
              </div>}
            </div>
          ) : (
            <>
              <input type="url" value={mangaUrl} onChange={(event) => onMangaUrlChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') onFetch() }} placeholder={isTextMode ? 'Dán URL chương văn bản' : 'Tìm truyện hoặc dán URL'} className={'h-10 min-w-0 flex-1 rounded-xl border px-3 text-sm outline-none ' + field} />
              <button type="button" onClick={onFetch} disabled={isFetching || !mangaUrl.trim()} className={'inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold disabled:opacity-50 ' + button}>{isFetching ? <LoaderCircle className="h-4 w-4 animate-spin" /> : isTextMode ? 'Lấy nội dung' : 'Lấy ảnh'}</button>
            </>
          )}
        </div>
        <div className="!hidden min-w-[14rem] flex-[0_1_25rem] items-end gap-2">
          <LanguageSelector compact label="Gốc" value={sourceLanguage} options={sourceLanguageOptions} theme={theme} onChange={onSourceLanguageChange} />
          <span className="mb-3 text-zinc-500">→</span>
          <LanguageSelector compact label="Dịch sang" value={targetLanguage} options={targetLanguageOptions} theme={theme} onChange={onTargetLanguageChange} />
        </div>
        <div className={(hasChapterMenu ? 'pointer-events-none absolute inset-0 z-10' : 'order-3 basis-full sm:order-none sm:basis-auto sm:flex-1') + ' flex items-center justify-between gap-2'}>
          <div className={hasChapterMenu ? 'flex w-full items-center justify-between' : 'ml-auto flex items-center gap-2'}>
            <button type="button" onClick={onPreviousPage} disabled={isFetching} className={arrows + (hasChapterMenu ? ' pointer-events-auto' : '')} aria-label="Trang trước"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" onClick={onNextPage} disabled={isFetching} className={arrows + (hasChapterMenu ? ' pointer-events-auto' : '')} aria-label="Trang sau"><ChevronRight className="h-5 w-5" /></button>
          </div>
          {false && <button type="button" aria-label="Ghép ảnh" onClick={() => onMergeImagesToggle(!mergeImagesEnabled)} />}
        </div>
      </div>
    </div>
  )
}
