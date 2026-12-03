import { ChevronLeft, ChevronRight, LoaderCircle, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import LanguageSelector from '@/components/LanguageSelector'
import { sourceLanguageOptions, targetLanguageOptions } from '@/components/UploadPanel'

type ImageControlBarProps = {
  mangaUrl: string
  onMangaUrlChange: (value: string) => void
  onFetch: () => void
  chapterList?: Array<{ id: string; chapter: string; title: string }>
  onChapterSelect?: (chapter: { id: string; chapter: string; title: string }) => void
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

export default function ImageControlBar({
  mangaUrl, onMangaUrlChange, onFetch, isFetching, isTextMode, chapterList = [], onChapterSelect,
  sourceLanguage, targetLanguage, onSourceLanguageChange, onTargetLanguageChange,
  theme, onPreviousPage, onNextPage,
  manualScanEnabled, onManualScanToggle,
  mergeImagesEnabled, onMergeImagesToggle,
}: ImageControlBarProps) {
  const dark = theme === 'dark'
  const [visible, setVisible] = useState(true)
  const [urlExpanded, setUrlExpanded] = useState(false)
  useEffect(() => {
    let lastScrollY = window.scrollY
    const handleScroll = () => {
      const currentScrollY = window.scrollY
      if (Math.abs(currentScrollY - lastScrollY) < 8) return
      setVisible(currentScrollY < lastScrollY || currentScrollY < 32)
      lastScrollY = currentScrollY
    }
    window.addEventListener('scroll', handleScroll, { passive: true })
    return () => window.removeEventListener('scroll', handleScroll)
  }, [])
  const field = dark ? 'border-zinc-700 bg-zinc-900 text-white placeholder:text-zinc-500' : 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400'
  const monochromeButton = dark
    ? 'border border-white bg-white text-black hover:bg-zinc-200'
    : 'border border-black bg-black text-white hover:bg-zinc-800'
  const arrowButton = `inline-flex h-10 w-12 items-center justify-center rounded-xl transition disabled:opacity-40 ${monochromeButton}`
  return (
    <div className={`fixed inset-x-2 bottom-2 z-50 mx-auto max-w-[1180px] rounded-2xl border p-2 shadow-2xl backdrop-blur-xl transition-all duration-200 sm:inset-x-4 sm:bottom-4 sm:p-3 ${visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-[calc(100%+1rem)] opacity-0'} ${dark ? 'border-zinc-700/80 bg-zinc-950/90 shadow-black/50' : 'border-zinc-300 bg-white/95 shadow-zinc-400/30'}`}>
      <div className="flex min-w-0 flex-wrap items-end justify-center gap-2">
        <div className={`flex min-w-0 overflow-hidden items-end gap-2 transition-[width] duration-200 sm:flex-none ${urlExpanded ? 'w-full sm:w-[24rem]' : 'w-full sm:w-10'}`}>
          <button type="button" onClick={() => setUrlExpanded((expanded) => !expanded)} aria-label={urlExpanded ? 'Thu nhỏ ô URL' : 'Mở rộng ô URL'} title={urlExpanded ? 'Thu nhỏ ô URL' : 'Mở rộng ô URL'} className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition ${monochromeButton}`}><Search className="h-4 w-4" /></button>
          <input type="url" value={mangaUrl} onChange={(event) => onMangaUrlChange(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') onFetch() }} placeholder={isTextMode ? 'Dán URL chương văn bản' : 'Tìm truyện hoặc dán URL'} className={`h-10 min-w-0 flex-1 rounded-xl border px-3 text-sm outline-none ${field}`} />
          <button type="button" onClick={onFetch} disabled={isFetching || !mangaUrl.trim()} className={`inline-flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-semibold transition disabled:opacity-50 ${monochromeButton}`}>{isFetching ? <LoaderCircle className="h-4 w-4 animate-spin" /> : isTextMode ? 'Lấy nội dung' : 'Lấy ảnh'}</button>
        </div>
        <div className="!hidden min-w-[14rem] flex-[0_1_25rem] items-end gap-2">
          <div className="min-w-0 flex-1"><LanguageSelector compact label="Gốc" value={sourceLanguage} options={sourceLanguageOptions} theme={theme} onChange={onSourceLanguageChange} /></div>
          <span className="mb-3 text-zinc-500">→</span>
          <div className="min-w-0 flex-1"><LanguageSelector compact label="Dịch sang" value={targetLanguage} options={targetLanguageOptions} theme={theme} onChange={onTargetLanguageChange} /></div>
        </div>
        <div className="order-3 flex basis-full items-center justify-between gap-2 sm:order-none sm:basis-auto sm:flex-1">
          <div className="flex min-w-[5rem] flex-col items-center justify-end gap-1">
            <span className="text-xs text-zinc-400">Quét thủ công</span>
            <button type="button" role="switch" aria-checked={manualScanEnabled} onClick={() => onManualScanToggle(!manualScanEnabled)} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-white transition ${manualScanEnabled ? 'bg-white' : 'bg-black'}`} aria-label="Bật hoặc tắt quét thủ công"><span className={`inline-block h-4 w-4 rounded-full transition-transform ${manualScanEnabled ? 'translate-x-6 bg-black' : 'translate-x-1 bg-white'}`} /></button>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button type="button" onClick={onPreviousPage} disabled={isFetching} className={arrowButton} aria-label="Trang trước" title="Trang trước"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" onClick={onNextPage} disabled={isFetching} className={arrowButton} aria-label="Trang sau" title="Trang sau"><ChevronRight className="h-5 w-5" /></button>
          </div>
            {false && <div className="flex min-w-[5rem] flex-col items-center justify-end gap-1">
            <span className="text-xs text-zinc-400">Ghép ảnh</span>
            <button type="button" role="switch" aria-checked={mergeImagesEnabled} onClick={() => onMergeImagesToggle(!mergeImagesEnabled)} className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border border-white transition ${mergeImagesEnabled ? 'bg-white' : 'bg-black'}`} aria-label="Bật hoặc tắt ghép ảnh"><span className={`inline-block h-4 w-4 rounded-full transition-transform ${mergeImagesEnabled ? 'translate-x-6 bg-black' : 'translate-x-1 bg-white'}`} /></button>
            </div>}
        </div>
      </div>
    </div>
  )
}
