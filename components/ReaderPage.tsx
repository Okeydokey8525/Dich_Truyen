'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import {
  BookOpen,
  Bell,
  ChevronLeft,
  ChevronRight,
  Upload,
  MessageCircle,
  Settings,
  X,
  ArrowRight,
  ArrowUp,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import PreviewCanvas from '@/components/PreviewCanvas'
import LongStripReader, { type StripPageStatus } from '@/components/LongStripReader'
import TranslationHistory, { type TranslationHistoryItem } from '@/components/TranslationHistory'
import TranslationGlossaryManager, { type TranslationGlossary } from '@/components/TranslationGlossary'
import UploadPanel from '@/components/UploadPanel'
import ImageControlBar from '@/components/ChapterImageControlBar'
import TextTranslatePanel from '@/components/TextTranslatePanel'
import useMangaTranslator from '@/components/useMangaTranslator'
import { rememberSeriesTitles, trackSeriesTitles } from '@/components/sfxFilter'
import ReadoraHeader from '@/components/ReadoraHeaderWithSources'
import type { TranslationOverlay, UploadedImage } from '@/components/types'

// Dùng khi bật "Xem bản gốc": ẩn chữ dịch và miếng vá nhưng vẫn giữ nguyên bản dịch đã có.
const NO_OVERLAYS: TranslationOverlay[] = []
const NO_OVERLAYS_BY_IMAGE: Record<string, TranslationOverlay[]> = {}
import { createReadoraJobId, getReadoraRequestHeaders } from '@/lib/clientRequestIdentity'
import { trackEvent } from '@/lib/analytics'
import ReportChapterButton from './ReportChapterDialog'
import { recordReading } from '@/lib/library'
import { isLightReaderBackground, readerBackgroundColor, useReaderPrefs } from '@/lib/readerPrefs'
import ReaderSettingsPanel from '@/components/ReaderSettingsPanel'
import { applyNames, suggestNames, useSeriesNames } from '@/lib/nameGlossary'

type ReaderLayout = 'strip' | 'page'
const READER_LAYOUT_KEY = 'readora-reader-layout'
const readerLayoutListeners = new Set<() => void>()
const subscribeReaderLayout = (listener: () => void) => {
  readerLayoutListeners.add(listener)
  window.addEventListener('storage', listener)
  return () => {
    readerLayoutListeners.delete(listener)
    window.removeEventListener('storage', listener)
  }
}
const readReaderLayout = (): ReaderLayout => (window.localStorage.getItem(READER_LAYOUT_KEY) === 'page' ? 'page' : 'strip')
const serverReaderLayout = (): ReaderLayout => 'strip'
const saveReaderLayout = (layout: ReaderLayout) => {
  window.localStorage.setItem(READER_LAYOUT_KEY, layout)
  readerLayoutListeners.forEach((listener) => listener())
}

function ReaderPageContent() {
  const searchParams = useSearchParams()
  const readerMode = searchParams.get('reader') === '1'
  const readerUrl = searchParams.get('url') || ''
  const readerChapter = searchParams.get('chapter') || ''
  const readerChapterTitle = searchParams.get('title') || ''
  const readerMangaId = searchParams.get('manga') || ''
  // Đợt 5B: "Đọc tiếp" mở lại đúng trang (số trang bắt đầu từ 1).
  const resumePage = Number.parseInt(searchParams.get('page') || '', 10) || 0
  const previousChapterId = searchParams.get('prevId') || ''
  const previousChapterNumber = searchParams.get('prevChapter') || ''
  const previousChapterTitle = searchParams.get('prevTitle') || ''
  const nextChapterId = searchParams.get('nextId') || ''
  const nextChapterNumber = searchParams.get('nextChapter') || ''
  const nextChapterTitle = searchParams.get('nextTitle') || ''
  const loadedReaderUrlRef = useRef('')
  const {
    activeEditorRegion,
    activeOverlayId,
    applyOverlaySentence,
    canvasRef,
    closeOverlayEditor,
    currentIndex,
    currentOverlays,
    deletePage,
    deleteOverlay,
    downloadCurrentImage,
    editorSentence,
    editorTranslation,
    getOverlayStyle,
    getPatchStyle,
    getOverlayEditorStyle,
    handleDrop,
    handleMouseDown,
    handleMouseMove,
    handleMouseUp,
    handleUpload,
    hoveredOverlayId,
    images,
    overlaysByImage,
    isDragging,
    isProcessing,
    isSelecting,
    isUpdatingOverlay,
    mergeImages,
    movePage,
    ocrText,
    clearSelection,
    resetImageSession,
    scanSelection,
    scanEntireImage,
    testRapidOCRWithComicDetector,
    scanWithGGLens,
    cancelScan,
    saveEditedTranslation,
    selectOverlay,
    startMoveSelection,
    startResizeSelection,
    textInput,
    textOutput,
    textTranslationError,
    textTranslationProgress,
    textChunkMappings,
    setTextOutput,
    textTargetLanguage,
    textTranslationModel,
    setTextTranslationModel,
    isTranslatingText,
    handleTranslateText,
    selectPage,
    selection,
    setHoveredOverlayId,
    setEditorSentence,
    setEditorTranslation,
    setIsDragging,
    setSourceLanguage,
    setTargetLanguage,
    setTextInput,
    setTextTargetLanguage,
    translatorMode,
    setTranslatorMode,
    sourceLanguage,
    targetLanguage,
    theme: siteTheme,
    drawImage,
    setImages,
    setCurrentIndex,
  } = useMangaTranslator()

  // State cho URL input
  const [mangaUrl, setMangaUrl] = useState('')
  const [readerMangaTitle, setReaderMangaTitle] = useState('')
  const [readerMangaCover, setReaderMangaCover] = useState<string | null>(null)
  const [headerSearchQuery, setHeaderSearchQuery] = useState('')
  const [hentaieraChapters, setHentaieraChapters] = useState<string[][]>([])
  const [hentaieraChapterIndex, setHentaieraChapterIndex] = useState(0)
  const [mangaDexNavigation, setMangaDexNavigation] = useState<{ chapter?: string; previousUrl?: string; nextUrl?: string; previousChapter?: string; nextChapter?: string; previousTitle?: string; nextTitle?: string; title?: string } | null>(null)
  const [mangaDexChapterList, setMangaDexChapterList] = useState<Array<{ id: string; chapter: string; title: string }>>([])
  const lazyBatchRef = useRef<{ url: string; nextStart: number; hasMore: boolean; loading: boolean; chapterSize?: number; batchSize?: number } | null>(null)
  const [isFetchingUrl, setIsFetchingUrl] = useState(false)
  const [autoImageProcessStage, setAutoImageProcessStage] = useState<'idle' | 'merge' | 'scan'>('idle')
  const [backgroundTranslationJob, setBackgroundTranslationJob] = useState<{
    nextIndex: number
    endIndex: number
    returnIndex: number
  } | null>(null)
  const autoTranslateImageRef = useRef<((targetImage?: UploadedImage) => Promise<boolean>) | null>(null)
  const pageActiveRef = useRef(false)
  // Cách hiển thị chương: 'strip' = cuộn dọc mọi trang (mặc định, như web truyện thường thấy);
  // 'page' = từng trang trên canvas, dùng khi cần quét vùng hoặc sửa bản dịch bằng tay.
  // Lưu trong localStorage; lúc máy chủ vẽ và lúc hydrate luôn là 'strip', sau đó mới đổi theo lựa chọn đã lưu.
  const readerLayout = useSyncExternalStore(subscribeReaderLayout, readReaderLayout, serverReaderLayout)
  const [canLoadMoreImages, setCanLoadMoreImages] = useState(false)
  // true = xem ảnh gốc (ẩn lớp dịch); việc dịch vẫn chạy ngầm để bật lại là có ngay.
  const [showOriginal, setShowOriginal] = useState(false)
  // Đợt 5D: tùy chọn đọc (bề rộng, khoảng cách, nền, chữ dịch) lưu trên máy.
  const readerPrefs = useReaderPrefs()
  const [readerPrefsOpen, setReaderPrefsOpen] = useState(false)
  // Đợt 5A: nút nổi chỉ hiện khi phần đầu trang (ô tìm kiếm, nút chế độ đọc) đã cuộn khỏi màn hình.
  const [scrolledPastHeader, setScrolledPastHeader] = useState(false)
  useEffect(() => {
    const update = () => setScrolledPastHeader(window.scrollY > 320)
    update()
    window.addEventListener('scroll', update, { passive: true })
    return () => window.removeEventListener('scroll', update)
  }, [])
  const [stripIndex, setStripIndex] = useState(0)
  const [stripScrollRequest, setStripScrollRequest] = useState<{ index: number; nonce: number; behavior?: ScrollBehavior } | null>(null)
  const [pageStatus, setPageStatus] = useState<Record<string, StripPageStatus>>({})
  const [stripQueueTick, setStripQueueTick] = useState(0)
  // Đợt 14: tên riêng người đọc đã đổi cho truyện này, áp lên bản dịch khi hiển thị (chế độ cuộn).
  const seriesNames = useSeriesNames(readerMangaId)
  const namedOverlaysByImage = useMemo(() => {
    if (seriesNames.length === 0) return overlaysByImage
    return Object.fromEntries(Object.entries(overlaysByImage).map(([id, overlays]) => [id, overlays.map((overlay) => {
      const translatedText = applyNames(overlay.translatedText, seriesNames)
      return translatedText === overlay.translatedText ? overlay : { ...overlay, translatedText }
    })])) as typeof overlaysByImage
  }, [overlaysByImage, seriesNames])
  const nameSuggestions = useMemo(
    () => readerPrefsOpen ? suggestNames(Object.values(overlaysByImage).flat(), seriesNames) : [],
    [overlaysByImage, readerPrefsOpen, seriesNames],
  )
  // Đợt 13: chương kế tiếp được lấy danh sách trang và dịch trước vài trang đầu.
  const prefetchRef = useRef<{ url: string; at: number; data: { success?: boolean; images?: string[]; chapterNavigation?: unknown } | null; loading: boolean; next: number } | null>(null)
  // Trang đã được đưa vào dịch tự động (dùng chung cho cả hai chế độ) để đổi chế độ
  // không làm quét lại trang đã dịch.
  const attemptedPageIdsRef = useRef(new Set<string>())
  const stripBusyRef = useRef(false)
  const [textUrl, setTextUrl] = useState('')
  const [textChapterTitle, setTextChapterTitle] = useState('')
  const [isFetchingTextUrl, setIsFetchingTextUrl] = useState(false)
  const [translationHistory, setTranslationHistory] = useState<TranslationHistoryItem[]>(() => {
    if (typeof window === 'undefined') return []
    try {
      const saved = JSON.parse(window.localStorage.getItem('readora-translation-history') || '[]')
      return Array.isArray(saved) ? saved.map((item, index) => ({
        ...item,
        id: typeof item.id === 'number' ? item.id : index + 1,
        edits: Array.isArray(item.edits) ? item.edits : [],
      })) : []
    } catch {
      return []
    }
  })
  const [activeHistoryId, setActiveHistoryId] = useState<number | null>(null)
  const [translationGlossary, setTranslationGlossary] = useState<TranslationGlossary>(() => {
    if (typeof window === 'undefined') return {}
    try {
      return JSON.parse(window.localStorage.getItem('readora-translation-glossary') || '{}')
    } catch {
      return {}
    }
  })
  const [glossaryOpenRequest, setGlossaryOpenRequest] = useState(0)
  const glossaryApplyGuardRef = useRef<string | null>(null)
  const glossaryBaseTextRef = useRef('')
  const lastGlossaryOutputRef = useRef('')

  const applyGlossaryToText = (text: string, entries: TranslationGlossary) => {
    let result = text
    for (const [source, replacement] of Object.entries(entries)) {
      if (source.trim() && replacement.trim()) result = result.split(source).join(replacement)
    }
    return result
  }

  const webtoonChapter = (() => {
    try {
      const parsedUrl = new URL(mangaUrl)
      const isWebtoon =
        parsedUrl.protocol === 'https:' &&
        (parsedUrl.hostname === 'webtoons.com' ||
          parsedUrl.hostname.endsWith('.webtoons.com'))
      const episodeNumber = Number(parsedUrl.searchParams.get('episode_no'))

      if (isWebtoon && Number.isInteger(episodeNumber) && episodeNumber >= 1) {
        return { parsedUrl, episodeNumber, kind: 'webtoon' as const }
      }

      const hentaieraMatch = parsedUrl.pathname.match(/^\/view\/(\d+)\/(\d+)\/?$/i)
      const hentaieraGallery = parsedUrl.pathname.match(/^\/gallery\/(\d+)\/?$/i)
      if ((parsedUrl.hostname === 'hentaiera.com' || parsedUrl.hostname.endsWith('.hentaiera.com')) && hentaieraGallery && (hentaieraChapters.length > 0 || lazyBatchRef.current?.chapterSize === 50)) {
        return { parsedUrl, episodeNumber: hentaieraChapterIndex + 1, galleryId: hentaieraGallery[1], kind: 'hentaiera-gallery' as const, totalChapters: hentaieraChapters.length || undefined, hasNextChapter: lazyBatchRef.current?.hasMore === true }
      }
      if ((parsedUrl.hostname === 'hentaiera.com' || parsedUrl.hostname.endsWith('.hentaiera.com')) && hentaieraMatch) {
        return { parsedUrl, episodeNumber: Number(hentaieraMatch[2]), galleryId: hentaieraMatch[1], kind: 'hentaiera' as const }
      }

      const hitomiMatch = parsedUrl.pathname.match(/^\/(?:reader|cg)\/[^/]*?(\d+)(?:\.html)?$/i)
      const hitomiPage = Number(parsedUrl.hash.replace(/^#/, ''))
      if ((parsedUrl.hostname === 'hitomi.la' || parsedUrl.hostname.endsWith('.hitomi.la')) && hitomiMatch && Number.isInteger(hitomiPage) && hitomiPage >= 1) {
        return { parsedUrl, episodeNumber: hitomiPage, galleryId: hitomiMatch[1], kind: 'hitomi' as const }
      }

      const mangaDexMatch = parsedUrl.pathname.match(/^\/chapter\/([0-9a-f-]{36})(?:\/|$)/i)
      if ((parsedUrl.hostname === 'mangadex.org' || parsedUrl.hostname.endsWith('.mangadex.org')) && mangaDexMatch) {
        return {
          parsedUrl,
          episodeNumber: Number(mangaDexNavigation?.chapter) || 0,
          kind: 'mangadex' as const,
          hasPreviousChapter: Boolean(mangaDexNavigation?.previousUrl),
          hasNextChapter: Boolean(mangaDexNavigation?.nextUrl),
        }
      }

      return null
    } catch {
      return null
    }
  })()

  // State cho auto translate
  const [isAutoTranslating, setIsAutoTranslating] = useState(false)
  const [toast, setToast] = useState<{
    message: string
    type: 'success' | 'error' | 'info'
  } | null>(null)
  const [isGuideOpen, setIsGuideOpen] = useState(false)
  const [showFetchedImages, setShowFetchedImages] = useState(false)
  const [manualScanEnabled, setManualScanEnabled] = useState(false)
  const [mergeImagesEnabled, setMergeImagesEnabled] = useState(false)
  const toggleManualScan = (enabled: boolean) => {
    setManualScanEnabled(enabled)
    if (!enabled) clearSelection()
  }
  const toggleMergeImages = (enabled: boolean) => {
    setMergeImagesEnabled(enabled)
  }
  const [hasMounted, setHasMounted] = useState(false)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showToast = (
    message: string,
    type: 'success' | 'error' | 'info' = 'info'
  ) => {
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current)
    }

    setToast({ message, type })
    toastTimerRef.current = setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 3500)
  }

  useEffect(() => {
    setHasMounted(true)
    const guideSeen = window.localStorage.getItem('readora-guide-seen')
    void guideSeen

    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    pageActiveRef.current = readerMode
    if (!readerMode) {
      // Leaving the reader must cancel the queue that advances through the chapter.
      cancelScan()
      setBackgroundTranslationJob(null)
      setAutoImageProcessStage('idle')
    }
  }, [cancelScan, readerMode])

  useEffect(() => () => {
    pageActiveRef.current = false
  }, [])

  useEffect(() => {
    if (!hasMounted || readerLayout !== 'page') return
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [currentIndex, hasMounted, readerLayout])

  // Chương mới (ảnh đầu đổi) ở chế độ cuộn dọc: quay về đầu chương.
  const firstImageId = images[0]?.id
  useEffect(() => {
    if (!hasMounted || readerLayout !== 'strip' || !firstImageId) return
    // LongStripReader tự báo lại trang đang xem (về 0) khi ảnh đầu đổi.
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy khi sang chương khác
  }, [firstImageId, hasMounted])

  useEffect(() => {
    if (translatorMode !== 'image' || !images[currentIndex]) return
    const frame = window.requestAnimationFrame(() => {
      drawImage(images[currentIndex].url)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [translatorMode, currentIndex, images.length])

  // Khi ảnh đang hiển thị dạng danh sách chuyển sang PreviewCanvas sau khi có overlay,
  // canvas được mount mới nên cần vẽ lại ảnh nền tại thời điểm đó.
  useEffect(() => {
    if (translatorMode !== 'image' || currentOverlays.length === 0 || !images[currentIndex]) return
    const frame = window.requestAnimationFrame(() => {
      drawImage(images[currentIndex].url)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [translatorMode, currentIndex, currentOverlays.length, images.length])

  useEffect(() => {
    window.localStorage.setItem('readora-translation-history', JSON.stringify(translationHistory))
  }, [translationHistory])

  useEffect(() => {
    window.localStorage.setItem('readora-translation-glossary', JSON.stringify(translationGlossary))
  }, [translationGlossary])

  useEffect(() => {
    if (!textOutput) {
      glossaryBaseTextRef.current = ''
      lastGlossaryOutputRef.current = ''
      glossaryApplyGuardRef.current = null
      return
    }
    const glossarySignature = JSON.stringify(translationGlossary)
    const currentSignature = `${glossarySignature}\u0000${textOutput}`
    if (glossaryApplyGuardRef.current === currentSignature) return
    const wasGlossaryOutput = textOutput === lastGlossaryOutputRef.current
    if (!wasGlossaryOutput) glossaryBaseTextRef.current = textOutput

    if (Object.keys(translationGlossary).length === 0) {
      lastGlossaryOutputRef.current = ''
      if (wasGlossaryOutput && glossaryBaseTextRef.current !== textOutput) {
        setTextOutput(glossaryBaseTextRef.current)
      }
      return
    }

    let nextText = glossaryBaseTextRef.current || textOutput
    for (const [source, replacement] of Object.entries(translationGlossary)) {
      if (source.trim() && replacement.trim()) nextText = nextText.split(source).join(replacement)
    }
    if (nextText !== textOutput) {
      lastGlossaryOutputRef.current = nextText
      glossaryApplyGuardRef.current = `${glossarySignature}\u0000${nextText}`
      setTextOutput(nextText)
    }
  }, [textOutput, translationGlossary, setTextOutput])

  useEffect(() => {
    if (!activeHistoryId || isTranslatingText || !textOutput) return
    setTranslationHistory((items) => items.map((item) => item.id === activeHistoryId
      ? { ...item, translatedText: textOutput }
      : item))
  }, [activeHistoryId, isTranslatingText, textOutput])

  useEffect(() => {
    if (!pageActiveRef.current || autoImageProcessStage === 'idle' || isFetchingUrl || isProcessing || images.length === 0) return

    if (autoImageProcessStage === 'merge') {
      void (async () => {
        try {
          // Reader mode hiển thị từng ảnh riêng; không ghép thành một canvas
          // dọc vì sẽ làm hỏng điều hướng Prev/Next.
          if (mergeImagesEnabled) {
            await mergeImages()
          }
          if (!pageActiveRef.current) return
          setAutoImageProcessStage('scan')
        } catch (error) {
          console.error('Auto merge failed:', error)
          setAutoImageProcessStage('idle')
          showToast('Ghép ảnh thất bại, không thể bắt đầu dịch tự động.', 'error')
        }
      })()
      return
    }

    if (autoImageProcessStage === 'scan') {
      if (!pageActiveRef.current) return
      setAutoImageProcessStage('idle')
      // Cuộn dọc: không dịch dồn cả chương; hàng đợi bên dưới dịch theo trang đang xem.
      if (readerLayout === 'strip') return
      setBackgroundTranslationJob({
        nextIndex: currentIndex,
        endIndex: images.length - 1,
        returnIndex: currentIndex,
      })
    }
  }, [autoImageProcessStage, currentIndex, images.length, isFetchingUrl, isProcessing, mergeImages, mergeImagesEnabled, readerLayout, scanWithGGLens])

  useEffect(() => {
    if (!pageActiveRef.current || !backgroundTranslationJob || isFetchingUrl || isProcessing || stripBusyRef.current || images.length === 0) return

    if (backgroundTranslationJob.nextIndex > backgroundTranslationJob.endIndex) {
      setBackgroundTranslationJob(null)
      showToast('Đã dịch xong toàn bộ ảnh trong chương.', 'success')
      return
    }

    const targetImage = images[backgroundTranslationJob.nextIndex]
    if (!targetImage) {
      setBackgroundTranslationJob(null)
      return
    }

    // Trang đã dịch ở chế độ cuộn dọc thì bỏ qua, không quét lại.
    if (attemptedPageIdsRef.current.has(targetImage.id)) {
      setBackgroundTranslationJob((job) => job ? { ...job, nextIndex: job.nextIndex + 1 } : null)
      return
    }
    attemptedPageIdsRef.current.add(targetImage.id)
    stripBusyRef.current = true
    setPageStatus((status) => ({ ...status, [targetImage.id]: 'translating' }))

    void scanWithGGLens(true, targetImage).then(() => {
      if (!pageActiveRef.current) return
      // Khi bật Ghép ảnh, mỗi ảnh vừa dịch xong sẽ tự cập nhật bản ghép
      // trước khi chuyển sang ảnh kế tiếp.
      setBackgroundTranslationJob((job) => job
        ? { ...job, nextIndex: job.nextIndex + 1 }
        : null)
    }).catch((error) => {
      console.error('Background image translation failed:', error)
      if (!pageActiveRef.current) return
      setBackgroundTranslationJob(null)
      showToast('Dịch nền bị dừng do một ảnh xử lý thất bại.', 'error')
    }).finally(() => {
      stripBusyRef.current = false
      setPageStatus((status) => ({ ...status, [targetImage.id]: 'done' }))
      setStripQueueTick((tick) => tick + 1)
    })
  }, [backgroundTranslationJob, images, isFetchingUrl, isProcessing, scanWithGGLens, stripQueueTick])

  // Hàng đợi dịch của chế độ cuộn dọc, lần lượt từng trang:
  // ưu tiên trang đang đọc + 2 trang kế; xong thì tự dịch tiếp các trang sau tới hết chương
  // (đợt 5E, theo yêu cầu 06/12) để người đọc cuộn xuống là đã có bản dịch.
  useEffect(() => {
    if (readerLayout !== 'strip' || !pageActiveRef.current || autoImageProcessStage !== 'idle') return
    if (isFetchingUrl || isProcessing || stripBusyRef.current || images.length === 0) return
    const notAttempted = (image: UploadedImage | undefined): image is UploadedImage =>
      Boolean(image) && !attemptedPageIdsRef.current.has(image!.id)
    const target = [stripIndex, stripIndex + 1, stripIndex + 2].map((index) => images[index]).find(notAttempted)
      ?? images.slice(stripIndex + 3).find(notAttempted)
    if (!target) return

    attemptedPageIdsRef.current.add(target.id)
    stripBusyRef.current = true
    setPageStatus((status) => ({ ...status, [target.id]: 'translating' }))
    void scanWithGGLens(true, target)
      .catch((error) => console.error('Strip translation failed:', error))
      .finally(() => {
        stripBusyRef.current = false
        setPageStatus((status) => ({ ...status, [target.id]: 'done' }))
        setStripQueueTick((tick) => tick + 1)
      })
  }, [autoImageProcessStage, images, isFetchingUrl, isProcessing, readerLayout, scanWithGGLens, stripIndex, stripQueueTick])

  const switchReaderLayout = (layout: 'strip' | 'page') => {
    if (layout === readerLayout) return
    saveReaderLayout(layout)
    if (layout === 'page') {
      const index = Math.min(stripIndex, Math.max(0, images.length - 1))
      setCurrentIndex(index)
      if (images[index]) {
        window.requestAnimationFrame(() => drawImage(images[index].url))
        // Giữ cách cũ của chế độ từng trang: dịch nền tới cuối chương (bỏ qua trang đã dịch).
        setBackgroundTranslationJob({ nextIndex: index, endIndex: images.length - 1, returnIndex: index })
      }
      return
    }
    // Sang cuộn dọc: dừng job dịch dồn (trang đang dịch dở vẫn chạy xong), cuộn tới trang đang xem.
    setBackgroundTranslationJob(null)
    setStripIndex(currentIndex)
    window.requestAnimationFrame(() => requestStripScroll(currentIndex, 'auto'))
  }

  // nonce tăng dần để bấm cùng một trang hai lần vẫn cuộn lại.
  const requestStripScroll = (index: number, behavior?: ScrollBehavior) =>
    setStripScrollRequest((previous) => ({ index, nonce: (previous?.nonce ?? 0) + 1, behavior }))

  const handleStripVisibleIndex = useCallback((index: number) => setStripIndex(index), [])

  // Nút trang trước/sau ở thanh dưới: cuộn dọc thì cuộn tới trang kề bên.
  const goToAdjacentPage = (direction: -1 | 1) => {
    if (readerLayout === 'page') {
      changeReaderPage(direction)
      return
    }
    const nextIndex = stripIndex + direction
    if (nextIndex >= images.length) {
      if (lazyBatchRef.current?.hasMore && !lazyBatchRef.current.chapterSize) void loadNextImageBatch()
      else if (webtoonChapter) void navigateWebtoonChapter(1)
      return
    }
    if (nextIndex < 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    requestStripScroll(nextIndex)
  }

  const saveGlossary = (entries: TranslationGlossary) => {
    const baseText = glossaryBaseTextRef.current || textOutput
    const nextText = baseText ? applyGlossaryToText(baseText, entries) : textOutput
    glossaryBaseTextRef.current = baseText
    lastGlossaryOutputRef.current = nextText
    glossaryApplyGuardRef.current = null
    setTranslationGlossary(entries)
    if (nextText !== textOutput) setTextOutput(nextText)
    if (!activeHistoryId) return
    const edits = Object.entries(entries).map(([source, replacement]) => ({ source, replacement }))
    setTranslationHistory((items) => items.map((item) => item.id === activeHistoryId ? { ...item, edits } : item))
  }

  const clearGlossary = () => saveGlossary({})

  const addGlossaryEntry = (source: string, replacement: string) => {
    if (!source.trim() || !replacement.trim()) return
    const next = { ...translationGlossary, [source.trim()]: replacement.trim() }
    saveGlossary(next)
  }

  const loadNextImageBatch = async () => {
    const batch = lazyBatchRef.current
    if (!batch || !batch.hasMore || batch.loading) return false
    batch.loading = true
    const batchSize = batch.batchSize ?? batch.chapterSize ?? 50
    try {
      const response = await fetch('/api/fetch-manga', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: batch.url, start: batch.nextStart, limit: batchSize }),
      })
      const data = await response.json()
      if (!response.ok || !data.success || !Array.isArray(data.images) || data.images.length === 0) {
        batch.hasMore = false
        setCanLoadMoreImages(false)
        return false
      }
      const newImages = (data.images as string[]).map((url, index) => ({
        id: `url_${Date.now()}_${batch.nextStart + index}`,
        url,
      }))
      const firstNewIndex = images.length
      setImages((prev: any[]) => [...prev, ...newImages])
      batch.nextStart += newImages.length
      batch.hasMore = data.hasMore !== false && newImages.length === batchSize
      setCanLoadMoreImages(batch.hasMore && !batch.chapterSize)
      setCurrentIndex(firstNewIndex)
      drawImage(newImages[0].url)
      setAutoImageProcessStage('merge')
      return true
    } catch (error) {
      console.error('Lazy image batch failed:', error)
      showToast(`Không lấy được ${batchSize} ảnh kế tiếp.`, 'error')
      return false
    } finally {
      batch.loading = false
    }
  }

  const changeReaderPage = (direction: -1 | 1) => {
    if (direction > 0 && currentIndex >= images.length - 1 && lazyBatchRef.current?.hasMore && !lazyBatchRef.current.chapterSize) {
      void loadNextImageBatch()
      return
    }
    const atBoundary = direction > 0
      ? currentIndex >= images.length - 1
      : currentIndex <= 0
    if (atBoundary && webtoonChapter) {
      void navigateWebtoonChapter(direction)
      return
    }
    const nextIndex = Math.max(0, Math.min(images.length - 1, currentIndex + direction))
    if (nextIndex === currentIndex || !images[nextIndex]) return
    setCurrentIndex(nextIndex)
    drawImage(images[nextIndex].url)
  }

  const deleteTranslationHistory = (id: number) => {
    setTranslationHistory((items) => items.filter((item) => item.id !== id))
    if (activeHistoryId !== id) return
    setActiveHistoryId(null)
    setTranslationGlossary({})
    setTextUrl('')
    setTextChapterTitle('')
    setTextInput('')
    setTextOutput('')
    setTranslatorMode('history')
  }

  const clearTranslationHistory = () => {
    setTranslationHistory([])
    setActiveHistoryId(null)
    setTranslationGlossary({})
    setTextUrl('')
    setTextChapterTitle('')
    setTextInput('')
    setTextOutput('')
  }

  useEffect(() => {
    if (textTranslationError) {
      showToast(textTranslationError, 'error')
    }
  }, [textTranslationError])

  const closeGuide = () => {
    setIsGuideOpen(false)
    window.localStorage.setItem('readora-guide-seen', '1')
  }

  // Hàm xử lý lấy ảnh từ URL
  const handleFetchFromUrl = async (
    urlOverride?: string,
    replaceImages = true,
  ): Promise<{ previousUrl?: string; nextUrl?: string; chapter?: string; previousChapter?: string; nextChapter?: string; title?: string; previousTitle?: string; nextTitle?: string } | null> => {
    const requestedUrl = (urlOverride ?? mangaUrl).trim()
    trackEvent('chapter_fetch_start')

    if (!requestedUrl) {
      showToast('Vui lòng nhập URL chương truyện', 'error')
      return null
    }

    // Mỗi URL là một phiên hình ảnh mới, không dùng lại ảnh/overlay của phiên trước.
    if (replaceImages) {
      setAutoImageProcessStage('idle')
      setBackgroundTranslationJob(null)
      resetImageSession()
    }

    try {
      setIsFetchingUrl(true)
      // Đợt 13: chương kế tiếp đã lấy sẵn danh sách trang (< 10 phút, link ảnh MangaDex@Home còn hạn) thì dùng luôn.
      const prefetched = prefetchRef.current
      const prefetchedData = prefetched?.url === requestedUrl && prefetched.data?.success && Date.now() - prefetched.at < 10 * 60 * 1000
        ? prefetched.data
        : null
      const response = prefetchedData ? null : await fetch('/api/fetch-manga', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: requestedUrl,
          start: 0,
          limit: (() => {
            try {
              const parsed = new URL(requestedUrl)
              if (/^(?:www\.)?hentaiera\.com$/i.test(parsed.hostname) && /^\/gallery\/\d+\/?$/i.test(parsed.pathname)) return 50
              if (/^(?:www\.)?rawkuma\.net$/i.test(parsed.hostname) && /\/chapter-[^/]+\/?$/i.test(parsed.pathname)) return 50
              return 50
            } catch { return 50 }
          })(),
        }),
      })
      const data = prefetchedData ?? await response!.json()
      console.log('Phản hồi lấy ảnh:', prefetchedData ? '(dùng bản lấy sẵn)' : '', data)

      if (data.success && data.images && data.images.length > 0) {
        const fetchedImages = data.images as string[]
        const isHentaiEraGallery = (() => {
          try {
            const parsed = new URL(requestedUrl)
            return /^(?:www\.)?hentaiera\.com$/i.test(parsed.hostname) && /^\/gallery\/\d+\/?$/i.test(parsed.pathname)
          } catch { return false }
        })()
        const isRawkumaChapter = (() => {
          try {
            const parsed = new URL(requestedUrl)
            return /^(?:www\.)?rawkuma\.net$/i.test(parsed.hostname) && /\/chapter-[^/]+\/?$/i.test(parsed.pathname)
          } catch { return false }
        })()
      setHentaieraChapters([])
      setHentaieraChapterIndex(0)
        setMangaDexNavigation(data.chapterNavigation ?? null)
        setBackgroundTranslationJob(null)
        const newImages = fetchedImages.map((imgData: string, index: number) => ({
          id: `url_${Date.now()}_${index}`,
          url: imgData
        }))

        lazyBatchRef.current = data.hasMore
          ? { url: requestedUrl, nextStart: newImages.length, hasMore: true, loading: false, chapterSize: isHentaiEraGallery ? 50 : undefined, batchSize: isRawkumaChapter ? 50 : undefined }
          : null
        setCanLoadMoreImages(Boolean(data.hasMore) && !isHentaiEraGallery)

        setImages((prev: any[]) =>
          replaceImages ? newImages : [...prev, ...newImages],
        )
        
        if (newImages.length > 0) {
          setCurrentIndex(0)
          drawImage(newImages[0].url)
          setAutoImageProcessStage('merge')
        }
        
        showToast(isHentaiEraGallery
          ? `Đã tải chương 1 với ${newImages.length} ảnh. Chuyển chương để lấy phần tiếp theo.`
          : `Đã tải ${newImages.length} ảnh đầu tiên${lazyBatchRef.current?.hasMore ? '. Bấm Next để lấy tiếp.' : '.'}`, 'success')
      } else {
        showToast(data.error || 'Không tìm thấy ảnh từ URL này', 'error')
      }
      return data.chapterNavigation ?? null
    } catch (error) {
      console.error('Error fetching manga:', error)
      return null
      showToast('Lỗi kết nối server. Vui lòng thử lại.', 'error')
    } finally {
      setIsFetchingUrl(false)
    }
  }

  // Chương đích (MangaDex) khi bấm chương trước/sau: dùng danh sách chương nếu có, không thì link trên URL.
  const mangaDexTarget = (direction: -1 | 1) => {
    const queryNavigationUrl = direction < 0
      ? (previousChapterId ? `https://mangadex.org/chapter/${previousChapterId}` : undefined)
      : (nextChapterId ? `https://mangadex.org/chapter/${nextChapterId}` : undefined)
    let nextUrl = direction < 0
      ? (mangaDexNavigation?.previousUrl || queryNavigationUrl)
      : (mangaDexNavigation?.nextUrl || queryNavigationUrl)
    let selectedChapter: { id: string; chapter: string; title: string } | undefined
    if (mangaDexChapterList.length > 0) {
      const currentId = mangaUrl.match(/\/chapter\/([0-9a-f-]{36})/i)?.[1]
      const currentIndex = mangaDexChapterList.findIndex((chapter) => chapter.id === currentId)
      const fallbackIndex = currentIndex >= 0 ? currentIndex : mangaDexChapterList.findIndex((chapter) => chapter.chapter === (readerChapter || mangaDexNavigation?.chapter))
      const targetIndex = direction > 0 ? fallbackIndex - 1 : fallbackIndex + 1
      selectedChapter = fallbackIndex >= 0 ? mangaDexChapterList[targetIndex] : undefined
      if (selectedChapter) nextUrl = `https://mangadex.org/chapter/${selectedChapter.id}`
    }
    if (!nextUrl) return null
    const targetChapterNumber = selectedChapter?.chapter || (direction < 0
      ? (mangaDexNavigation?.previousChapter || previousChapterNumber)
      : (mangaDexNavigation?.nextChapter || nextChapterNumber))
    const targetChapterTitle = selectedChapter?.title || (direction < 0
      ? (mangaDexNavigation?.previousTitle || previousChapterTitle)
      : (mangaDexNavigation?.nextTitle || nextChapterTitle))
    return { nextUrl, targetChapterNumber, targetChapterTitle }
  }

  // Đợt 13: chế độ cuộn, truyện MangaDex. Khi cả chương đã dịch xong và người đọc tới 5 trang cuối,
  // lấy sẵn danh sách trang chương sau rồi dịch trước PREFETCH_PAGES trang đầu, từng trang một, chỉ khi
  // hàng đợi đang rảnh. Kết quả nằm trong bộ nhớ trang (components/pageCache.ts) và cache máy chủ, nên bấm
  // "Chương sau" là trang đầu có bản dịch ngay. Không dịch trước nếu người đọc chưa tới cuối chương (đỡ tốn hạn mức).
  const PREFETCH_PAGES = 3
  useEffect(() => {
    if (readerLayout !== 'strip' || !pageActiveRef.current || autoImageProcessStage !== 'idle') return
    if (isFetchingUrl || isProcessing || stripBusyRef.current || images.length === 0) return
    if (webtoonChapter?.kind !== 'mangadex' || stripIndex < images.length - 5) return
    if (images.some((image) => !attemptedPageIdsRef.current.has(image.id))) return
    const target = mangaDexTarget(1)
    if (!target) return
    let job = prefetchRef.current
    if (!job || job.url !== target.nextUrl) {
      job = { url: target.nextUrl, at: 0, data: null, loading: false, next: 0 }
      prefetchRef.current = job
    }
    if (job.next >= PREFETCH_PAGES || job.loading) return
    const current = job
    if (!current.data) {
      current.loading = true
      fetch('/api/fetch-manga', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: current.url, start: 0, limit: 50 }),
      })
        .then((response) => response.json())
        .then((data) => { current.data = data; current.at = Date.now() })
        .catch(() => { current.next = PREFETCH_PAGES })
        .finally(() => { current.loading = false; setStripQueueTick((tick) => tick + 1) })
      return
    }
    const url = current.data.success ? current.data.images?.[current.next] : undefined
    if (!url) {
      current.next = PREFETCH_PAGES
      return
    }
    const index = current.next
    current.next += 1
    stripBusyRef.current = true
    console.info('[Readora dịch trước] chương sau, trang', index + 1)
    void scanWithGGLens(true, { id: `prefetch_${index}_${Date.now()}`, url })
      .catch((error) => console.warn('[Readora dịch trước] lỗi:', error))
      .finally(() => {
        stripBusyRef.current = false
        setStripQueueTick((tick) => tick + 1)
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mangaDexTarget đọc state đã có trong danh sách phụ thuộc
  }, [autoImageProcessStage, images, isFetchingUrl, isProcessing, readerLayout, scanWithGGLens, stripIndex, stripQueueTick, mangaDexNavigation, mangaDexChapterList, mangaUrl])

  const navigateWebtoonChapter = async (direction: -1 | 1) => {
    if (!webtoonChapter) return

    if (webtoonChapter.kind === 'hentaiera-gallery') {
      const nextIndex = hentaieraChapterIndex + direction
      if (nextIndex < 0 || (direction > 0 && lazyBatchRef.current?.hasMore !== true)) return
      const start = nextIndex * 50
      setIsFetchingUrl(true)
      try {
        const response = await fetch('/api/fetch-manga', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: webtoonChapter.parsedUrl.toString(), start, limit: 50 }),
        })
        const data = await response.json()
        if (!response.ok || !data.success || !Array.isArray(data.images) || data.images.length === 0) {
          showToast(data.error || 'Không lấy được chương tiếp theo.', 'error')
          return
        }
        const mappedImages = (data.images as string[]).map((url, index) => ({ id: `hentaiera_${nextIndex}_${index}_${Date.now()}`, url }))
        setHentaieraChapterIndex(nextIndex)
        setAutoImageProcessStage('idle')
        setBackgroundTranslationJob(null)
        resetImageSession()
        setImages(mappedImages)
        setCurrentIndex(0)
        drawImage(mappedImages[0].url)
        lazyBatchRef.current = { url: webtoonChapter.parsedUrl.toString(), nextStart: start + mappedImages.length, hasMore: data.hasMore === true, loading: false, chapterSize: 50 }
        setCanLoadMoreImages(false)
        setAutoImageProcessStage('merge')
      } finally {
        setIsFetchingUrl(false)
      }
      return
    }

    if (webtoonChapter.kind === 'mangadex') {
      const target = mangaDexTarget(direction)
      if (!target) {
        showToast(direction < 0 ? 'Đây là chap đầu tiên' : 'Đây là chap cuối cùng', 'info')
        return
      }
      const { nextUrl, targetChapterNumber, targetChapterTitle } = target
      setMangaDexNavigation((current) => ({ ...current, chapter: targetChapterNumber, title: targetChapterTitle }))
      setMangaUrl(nextUrl)
      const fetchedNavigation = await handleFetchFromUrl(nextUrl, true)
      if (targetChapterNumber) {
        const nextReaderUrl = new URL(window.location.href)
        nextReaderUrl.searchParams.set('chapter', targetChapterNumber)
        nextReaderUrl.searchParams.set('title', targetChapterTitle)
        nextReaderUrl.searchParams.set('url', nextUrl)
        const idFromUrl = (value?: string) => value?.match(/\/chapter\/([0-9a-f-]{36})/i)?.[1]
        for (const key of ['prevId', 'prevChapter', 'prevTitle', 'nextId', 'nextChapter', 'nextTitle', 'page']) nextReaderUrl.searchParams.delete(key)
        const previousId = idFromUrl(fetchedNavigation?.previousUrl)
        const nextId = idFromUrl(fetchedNavigation?.nextUrl)
        if (previousId) {
          nextReaderUrl.searchParams.set('prevId', previousId)
          if (fetchedNavigation?.previousChapter) nextReaderUrl.searchParams.set('prevChapter', fetchedNavigation.previousChapter)
          if (fetchedNavigation?.previousTitle) nextReaderUrl.searchParams.set('prevTitle', fetchedNavigation.previousTitle)
        }
        if (nextId) {
          nextReaderUrl.searchParams.set('nextId', nextId)
          if (fetchedNavigation?.nextChapter) nextReaderUrl.searchParams.set('nextChapter', fetchedNavigation.nextChapter)
          if (fetchedNavigation?.nextTitle) nextReaderUrl.searchParams.set('nextTitle', fetchedNavigation.nextTitle)
        }
        window.history.replaceState(window.history.state, '', nextReaderUrl.toString())
      }
      return
    }

    const nextEpisode = webtoonChapter.episodeNumber + direction
    if (nextEpisode < 1) {
      showToast('Đây là chap đầu tiên', 'info')
      return
    }

    const nextUrl = new URL(webtoonChapter.parsedUrl.toString())
    if (webtoonChapter.kind === 'webtoon') {
      nextUrl.searchParams.set('episode_no', String(nextEpisode))
    } else if (webtoonChapter.kind === 'hentaiera') {
      nextUrl.pathname = `/view/${webtoonChapter.galleryId}/${nextEpisode}/`
    } else {
      nextUrl.hash = `#${nextEpisode}`
    }
    setMangaUrl(nextUrl.toString())
    await handleFetchFromUrl(nextUrl.toString(), true)
  }

  // Hàm xử lý dịch tự động
  const handleAutoTranslate = async (targetImage?: UploadedImage): Promise<boolean> => {
    if (images.length === 0) {
      showToast('Vui lòng upload ảnh hoặc lấy ảnh từ URL trước', 'error')
      return false
    }

    const imageToTranslate = targetImage ?? images[currentIndex]
    if (!imageToTranslate) return false

    try {
      setIsAutoTranslating(true)
      
      // Lấy ảnh base64
      const response = await fetch(imageToTranslate.url)
      const blob = await response.blob()
      const reader = new FileReader()
      const base64 = await new Promise<string>((resolve) => {
        reader.onloadend = () => resolve(reader.result as string)
        reader.readAsDataURL(blob)
      })

      // Gọi API auto-translate
      const apiResponse = await fetch('/api/auto-translate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...getReadoraRequestHeaders(createReadoraJobId()),
        },
        body: JSON.stringify({
          imageBase64: base64,
          sourceLanguage: sourceLanguage || 'eng',
          targetLanguage: targetLanguage || 'vi',
        }),
      })

      const data = await apiResponse.json()

      if (data.success) {
        // Thay thế ảnh hiện tại bằng ảnh đã dịch
        setImages((previous) => previous.map((item) => item.id === imageToTranslate.id
          ? { ...item, url: data.imageWithTranslation }
          : item
        ))
        if (imageToTranslate.id === images[currentIndex]?.id) drawImage(data.imageWithTranslation)
        
        showToast(`Đã dịch ${data.count} dòng chữ.`, 'success')
        return true
      } else {
        showToast(data.error || 'Dịch thất bại', 'error')
        return false
      }
    } catch (error) {
      console.error('Auto translate error:', error)
      showToast('Lỗi kết nối server', 'error')
      return false
    } finally {
      setIsAutoTranslating(false)
    }
  }

  autoTranslateImageRef.current = handleAutoTranslate

  const handleFetchTextFromUrl = async () => {
    if (!textUrl.trim()) {
      showToast('Vui lòng nhập URL chương truyện', 'error')
      return
    }

    try {
      setIsFetchingTextUrl(true)
      const response = await fetch('/api/fetch-text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: textUrl.trim() }),
      })
      const data = await response.json()

      if (!response.ok || !data.success) {
        showToast(data.error || 'Không lấy được nội dung chương', 'error')
        return
      }

      setTextChapterTitle(data.title || `Nội dung từ ${data.site}`)
      const cleanContent = data.content
          .replace(/&#x20;|&#32;|&nbsp;/gi, ' ')
          .replace(/\s+$/g, '')
      setTextInput(cleanContent)
      setTextOutput('')
      const historyItem: TranslationHistoryItem = {
        id: translationHistory.reduce((max, item) => Math.max(max, item.id), 0) + 1,
        url: textUrl.trim(),
        title: data.title || `Nội dung từ ${data.site}`,
        originalText: cleanContent,
        translatedText: '',
        createdAt: new Date().toISOString(),
        edits: [],
      }
      setTranslationHistory((items) => [historyItem, ...items].slice(0, 30))
      setActiveHistoryId(historyItem.id)
      setTranslationGlossary({})
      setTranslatorMode('text')
      setIsFetchingTextUrl(false)
      await handleTranslateText(cleanContent)
    } catch (error) {
      console.error('Text chapter fetch error:', error)
      showToast('Lỗi kết nối server. Vui lòng thử lại.', 'error')
    } finally {
      setIsFetchingTextUrl(false)
    }
  }

  const handleTranslateOnly = async () => {
    if (!textInput.trim()) return
    await handleTranslateText(textInput)
  }

  useEffect(() => {
    if (!readerMode || !readerUrl || loadedReaderUrlRef.current === readerUrl) return
    loadedReaderUrlRef.current = readerUrl
    setMangaUrl(readerUrl)
    void handleFetchFromUrl(readerUrl, true)
  }, [readerMode, readerUrl])

  useEffect(() => {
    if (!readerMode || !readerMangaId) return
    const isRawkuma = readerMangaId.startsWith('rawkuma_') || !/^[0-9a-f-]{36}$/i.test(readerMangaId)
    const rawkumaSlug = readerMangaId.startsWith('rawkuma_') ? readerMangaId.slice('rawkuma_'.length) : readerMangaId
    const job = fetch(isRawkuma
      ? `/api/rawkuma?action=detail&slug=${encodeURIComponent(rawkumaSlug)}`
      : `/api/mangadex?action=detail&id=${encodeURIComponent(readerMangaId)}`)
      .then((response) => response.json())
      .then((data) => {
        if (data.manga?.title) {
          rememberSeriesTitles(readerMangaId, [data.manga.title, ...(Array.isArray(data.manga.altTitles) ? data.manga.altTitles : [])])
          setReaderMangaTitle(data.manga.title)
          setReaderMangaCover(typeof data.manga.cover === 'string' ? data.manga.cover : null)
          setHeaderSearchQuery(data.manga.title)
        }
        if (!Array.isArray(data.chapters)) return
        setMangaDexChapterList(data.chapters
          .map((chapter: { id?: string; chapter?: string; title?: string }) => ({
            id: chapter.id || '',
            chapter: chapter.chapter || 'Oneshot',
            title: chapter.title || '',
          }))
          .filter((chapter: { id: string }) => Boolean(chapter.id))
          .sort((left: { chapter: string }, right: { chapter: string }) => Number.parseFloat(right.chapter) - Number.parseFloat(left.chapter)))
      })
      .catch((error) => console.warn('[MangaDex navigation] chapter list failed:', error))
    trackSeriesTitles(readerMangaId, job)
  }, [readerMode, readerMangaId])

  // Đợt 5B: ghi lịch sử đọc trên máy (truyện, chương, trang đang xem) và đánh dấu chương đã đọc.
  const currentChapterId = mangaUrl.match(/\/chapter\/([0-9a-f-]{36})/i)?.[1] ?? ''
  const currentChapterInfo = currentChapterId ? mangaDexChapterList.find((chapter) => chapter.id === currentChapterId) : undefined
  const currentChapterNumber = currentChapterInfo?.chapter || mangaDexNavigation?.chapter || readerChapter
  const currentChapterTitle = currentChapterInfo ? currentChapterInfo.title : (mangaDexNavigation?.title || readerChapterTitle)
  const currentPageNumber = (readerLayout === 'page' ? currentIndex : stripIndex) + 1

  // Đợt 6D: phím ← → chuyển chương (như TruyenQQ/NetTruyen). Bỏ qua khi đang gõ chữ, giữ phím Ctrl/Alt/Cmd,
  // đang mở hộp thoại, hoặc đang tải chương.
  const navigateChapterRef = useRef<(direction: -1 | 1) => void>(() => undefined)
  useEffect(() => {
    navigateChapterRef.current = (direction) => { if (!isFetchingUrl) void navigateWebtoonChapter(direction) }
  })
  useEffect(() => {
    if (!readerMode) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      trackEvent('chapter_key_nav', { direction: event.key === 'ArrowLeft' ? 'prev' : 'next' })
      navigateChapterRef.current(event.key === 'ArrowLeft' ? -1 : 1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [readerMode])
  const reportInfo = { mangaId: readerMangaId, mangaTitle: readerMangaTitle, chapter: currentChapterNumber || '', chapterUrl: mangaUrl || readerUrl, page: images.length ? Math.min(currentPageNumber, images.length) : null, layout: readerLayout }
  useEffect(() => {
    if (!readerMode || !readerMangaId || !readerMangaTitle || !mangaUrl || images.length === 0) return
    // Chờ một chút: cuộn nhanh qua nhiều trang chỉ ghi một lần.
    const timer = window.setTimeout(() => recordReading({
      mangaId: readerMangaId,
      title: readerMangaTitle,
      cover: readerMangaCover,
      chapter: currentChapterNumber,
      chapterTitle: currentChapterTitle,
      chapterUrl: mangaUrl,
      page: Math.min(currentPageNumber, images.length),
      pageCount: images.length,
    }, currentChapterId || null), 800)
    return () => window.clearTimeout(timer)
  }, [readerMode, readerMangaId, readerMangaTitle, readerMangaCover, mangaUrl, currentChapterId, currentChapterNumber, currentChapterTitle, currentPageNumber, images.length])

  // Mở từ "Đọc tiếp": tới trang đã đọc dở một lần. Từng trang: chọn thẳng trang đó.
  // Cuộn dọc: cuộn tới trang, lặp lại sau 1,2 s vì ảnh phía trên tải xong làm lệch vị trí.
  const resumeAppliedRef = useRef(false)
  useEffect(() => {
    if (resumeAppliedRef.current || resumePage < 2 || images.length === 0) return
    resumeAppliedRef.current = true
    const index = Math.min(resumePage, images.length) - 1
    if (readerLayout === 'page') {
      setCurrentIndex(index)
      return
    }
    const scrollToResume = () => setStripScrollRequest((previous) => ({ index, nonce: (previous?.nonce ?? 0) + 1, behavior: 'auto' }))
    scrollToResume()
    window.setTimeout(scrollToResume, 1200)
  }, [resumePage, images.length, readerLayout, setCurrentIndex])

  // Link ảnh MangaDex@Home có thể hết hạn hoặc máy chủ ảnh hỏng giữa chừng: khi một trang lỗi,
  // xin lại danh sách trang của chương (MangaDex có thể trả máy chủ khác) và thay link, giữ nguyên id
  // nên bản dịch đã có vẫn còn. Tự động tối đa 3 lần mỗi chương, cách nhau ≥ 20 s; bấm "Thử lại" thì luôn xin.
  const imageRefreshRef = useRef<{ chapterUrl: string; count: number; at: number; running: boolean }>({ chapterUrl: '', count: 0, at: 0, running: false })
  const handleStripImageError = useCallback((_index: number, manual: boolean) => {
    const chapterUrl = mangaUrl
    if (!/mangadex\.org\/chapter\//i.test(chapterUrl)) return
    const state = imageRefreshRef.current
    if (state.chapterUrl !== chapterUrl) Object.assign(state, { chapterUrl, count: 0, at: 0, running: false })
    if (state.running) return
    if (!manual && (state.count >= 3 || Date.now() - state.at < 20_000)) return
    Object.assign(state, { running: true, count: state.count + 1, at: Date.now() })
    void (async () => {
      try {
        const response = await fetch('/api/fetch-manga', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: chapterUrl, start: 0, limit: 50 }),
        })
        const data = await response.json() as { success?: boolean; images?: string[]; error?: string }
        if (!data.success || !Array.isArray(data.images)) {
          if (manual) showToast(data.error || 'Chưa lấy lại được ảnh, thử lại sau.', 'error')
          return
        }
        const fresh = data.images
        if (imageRefreshRef.current.chapterUrl !== chapterUrl) return
        setImages((previous: UploadedImage[]) => previous.length !== fresh.length || previous.every((item, index) => item.url === fresh[index])
          ? previous
          : previous.map((item, index) => (item.url === fresh[index] ? item : { ...item, url: fresh[index] })))
      } catch {
        if (manual) showToast('Lỗi kết nối, thử lại sau.', 'error')
      } finally {
        imageRefreshRef.current.running = false
      }
    })()
  }, [mangaUrl, setImages])

  const stripReading = translatorMode === 'image' && readerLayout === 'strip'
  // Đợt 6E: màu khung trang đọc. Cuộn dọc: theo màu nền đọc (mặc định "Theo giao diện");
  // từng trang / sửa bản dịch: theo nút Sáng/Tối của web. theme dưới đây dùng cho mọi phần bên trong.
  const readerLight = stripReading ? isLightReaderBackground(readerPrefs, siteTheme) : siteTheme === 'light'
  const theme: 'light' | 'dark' = readerLight ? 'light' : 'dark'
  const lightReaderBackground = readerLight
  const chrome = readerLight
    ? {
        bar: 'bg-white text-[#2f3440] shadow-sm ring-1 ring-black/5',
        hover: 'hover:text-[#4b43c9]',
        muted: 'text-[#6b7180]',
        kbd: 'border-[#b8bdcb] text-[#2f3440]',
        ghost: 'text-[#4a5060] hover:bg-white hover:text-[#4b43c9]',
        group: 'bg-white ring-1 ring-black/10',
        tab: 'text-[#4a5060] hover:text-[#4b43c9]',
        tabActive: 'bg-[#4b43c9] text-white',
        pill: 'bg-white text-[#4a5060] ring-1 ring-black/10 hover:text-[#4b43c9]',
        card: 'bg-white shadow-sm ring-1 ring-black/5',
        button: 'bg-[#eef0f4] text-[#1f2330] hover:bg-[#e2e5ec]',
        primary: 'bg-[#4b43c9] text-white hover:bg-[#3b34a8]',
      }
    : {
        bar: 'bg-[#242424] text-zinc-300',
        hover: 'hover:text-white',
        muted: 'text-zinc-500',
        kbd: 'border-zinc-600 text-zinc-300',
        ghost: 'text-zinc-400 hover:bg-[#242424] hover:text-white',
        group: 'bg-[#242424]',
        tab: 'text-zinc-300 hover:text-white',
        tabActive: 'bg-white text-black',
        pill: 'bg-[#242424] text-zinc-300 hover:text-white',
        card: 'bg-[#242424]',
        button: 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
        primary: 'bg-white text-black hover:bg-zinc-200',
      }

  return (
    <main
      style={stripReading ? { backgroundColor: readerBackgroundColor(readerPrefs, siteTheme) } : undefined}
      className={`min-h-screen overflow-x-hidden ${stripReading ? (theme === 'dark' ? 'text-white' : 'text-zinc-950') : (
        theme === 'dark'
          ? 'bg-black text-white'
          : 'bg-[linear-gradient(180deg,#f8fafc_0%,#eef2ff_100%)] text-zinc-950'
      )}`}
    >
      <div
        className={`absolute inset-0 ${
          theme === 'dark'
            ? 'bg-[radial-gradient(circle_at_top,rgba(120,119,198,0.15),transparent_40%)]'
            : 'bg-[radial-gradient(circle_at_top,rgba(56,189,248,0.18),transparent_45%)]'
        }`}
      />

      <div className="relative">
        <ReadoraHeader initialQuery={headerSearchQuery || readerMangaTitle} onQueryChange={setHeaderSearchQuery} />
        <div className="mx-auto w-full max-w-[1440px] px-4 py-4 sm:px-8 sm:py-5 md:py-6">

          <div className="hidden mb-5 flex items-center justify-between gap-4">
            <div
              className={`inline-flex items-center gap-3 text-2xl font-black tracking-[0.18em] ${theme === 'dark' ? 'text-[#7a76c5]' : 'text-[#4e4a92]'}`}
            >
              <div
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-[#292749] text-[#b8b6e9]"
              >
                <Image
                  src="/upload/logo.png"
                  alt="Readora logo"
                  width={28}
                  height={28}
                  className="h-7 w-7 object-contain"
                  priority
                />
              </div>
              <div>
                <div className="font-black uppercase tracking-[0.18em]">
                  Readora
                </div>
                <div
                  className={`hidden text-xs ${
                    theme === 'dark'
                      ? 'text-zinc-400'
                      : 'text-zinc-500'
                  }`}
                >
                  Đọc truyện dễ dàng hơn
                </div>
              </div>
            </div>

          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault()
              void handleFetchFromUrl()
            }}
            className={`hidden mb-5 flex h-12 items-center rounded-2xl px-4 ${theme === 'dark' ? 'bg-[#242424]' : 'bg-white shadow-sm'}`}
          >
            <Search className="h-5 w-5 shrink-0 text-zinc-500" />
            <input
              value={mangaUrl}
              onChange={(event) => setMangaUrl(event.target.value)}
              placeholder="Link truyện / Tìm kiếm"
              className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none placeholder:text-zinc-500"
            />
            <button type="button" onClick={() => void handleFetchFromUrl()} aria-label="Tải lại" className="rounded-full p-2 text-zinc-500 hover:bg-zinc-700 hover:text-zinc-200"><RefreshCw className="h-5 w-5" /></button>
            <button type="submit" aria-label="Mở truyện" className="rounded-full p-2 text-zinc-400 hover:bg-zinc-700 hover:text-white"><ArrowRight className="h-6 w-6" /></button>
          </form>

          <div className="hidden mb-5 text-center sm:mb-6">
            <p
              className={`mx-auto max-w-xl text-sm leading-relaxed sm:text-base ${
                theme === 'dark'
                  ? 'text-zinc-400'
                  : 'text-zinc-600'
              }`}
            >
              Tải lên các trang manga, manhwa hoặc manhua,
              quét từng khung thoại và dịch trực tiếp
              trên hình ảnh.
            </p>

            <div
              className={`mx-auto mt-4 max-w-2xl rounded-2xl border px-4 py-3 text-sm leading-relaxed sm:mt-5 ${
                theme === 'dark'
                  ? 'border-zinc-800 bg-zinc-900/60 text-zinc-300'
                  : 'border-zinc-200 bg-white/80 text-zinc-700'
              }`}
            >
              Support • Contact • Feedback: {' '}
              <a
                href="mailto:tranthanhnguyenviet@gmail.com"
                className={`font-semibold underline underline-offset-4 ${
                  theme === 'dark'
                    ? 'text-white'
                    : 'text-zinc-950'
                }`}
              >
                tranthanhnguyenviet@gmail.com
              </a>
            </div>
          </div>

          {/* Tabs - chỉ giữ Image và Text */}
          <section className="mb-6 text-center">
            <h1 className={`text-2xl font-black sm:text-3xl ${lightReaderBackground ? 'text-[#1f2330]' : 'text-zinc-100'}`}>{mangaDexNavigation?.chapter || readerChapter ? `Chương ${mangaDexNavigation?.chapter || readerChapter}` : 'Đang đọc chương'}</h1>
            {(mangaDexNavigation?.title || readerChapterTitle) && <p className={`mt-1 text-sm ${lightReaderBackground ? 'text-[#4a5060]' : 'text-zinc-400'}`}>{mangaDexNavigation?.title || readerChapterTitle}</p>}
            <div className={`mt-7 grid grid-cols-[1fr_auto_1fr] items-center px-3 py-3 text-sm font-semibold ${chrome.bar}`}>
              <button type="button" onClick={() => void navigateWebtoonChapter(-1)} aria-keyshortcuts="ArrowLeft" className={`justify-self-start ${chrome.hover}`}>‹ Chương trước</button>
              {readerMangaId ? <Link href={`/manga/${readerMangaId}`} className={chrome.hover}>Mục lục</Link> : <button type="button" onClick={() => window.history.back()} className={chrome.hover}>Mục lục</button>}
              <button type="button" onClick={() => void navigateWebtoonChapter(1)} aria-keyshortcuts="ArrowRight" className={`justify-self-end ${chrome.hover}`}>Chương sau ›</button>
            </div>
            <div className={`mt-2 flex items-center justify-center gap-4 text-xs ${chrome.muted}`}>
              <span className="hidden [@media(hover:hover)]:inline">Phím <kbd className={`rounded border px-1 font-sans ${chrome.kbd}`}>←</kbd> <kbd className={`rounded border px-1 font-sans ${chrome.kbd}`}>→</kbd> để chuyển chương</span>
              <ReportChapterButton info={reportInfo} onDone={showToast} className={`flex items-center gap-1.5 rounded-full px-2 py-1 font-semibold ${chrome.ghost}`} />
            </div>
            {translatorMode === 'image' && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-xs">
                <div role="group" aria-label="Cách hiển thị chương" className={`inline-flex rounded-full p-1 ${chrome.group}`}>
                  <button type="button" aria-pressed={readerLayout === 'strip'} onClick={() => switchReaderLayout('strip')} className={`rounded-full px-4 py-1.5 font-semibold transition ${readerLayout === 'strip' ? chrome.tabActive : chrome.tab}`}>
                    Cuộn dọc
                  </button>
                  <button type="button" aria-pressed={readerLayout === 'page'} onClick={() => switchReaderLayout('page')} className={`rounded-full px-4 py-1.5 font-semibold transition ${readerLayout === 'page' ? chrome.tabActive : chrome.tab}`}>
                    Từng trang · sửa bản dịch
                  </button>
                </div>
                <button
                  type="button"
                  aria-pressed={showOriginal}
                  onClick={() => setShowOriginal((value) => !value)}
                  className={`rounded-full px-4 py-2 font-semibold transition ${showOriginal ? 'bg-amber-300 text-black hover:bg-amber-200' : chrome.pill}`}
                >
                  {showOriginal ? 'Đang xem bản gốc · bật bản dịch' : 'Xem bản gốc'}
                </button>
                {readerLayout === 'strip' && (
                  <button
                    type="button"
                    aria-expanded={readerPrefsOpen}
                    onClick={() => setReaderPrefsOpen(true)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 font-semibold transition ${chrome.pill}`}
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    Tùy chọn đọc
                  </button>
                )}
              </div>
            )}
          </section>

          {translatorMode === 'image' && readerLayout === 'strip' && images.length > 0 && scrolledPastHeader && (
            <div className="fixed right-3 top-3 z-40 flex items-center gap-1 rounded-full bg-black/75 p-1 pl-3 text-xs font-medium text-zinc-100 shadow-lg backdrop-blur">
              <span aria-live="polite">{Math.min(stripIndex + 1, images.length)} / {images.length}</span>
              <button
                type="button"
                aria-pressed={showOriginal}
                onClick={() => setShowOriginal((value) => !value)}
                className={`rounded-full px-2.5 py-1 font-semibold max-sm:min-h-10 max-sm:px-3 ${showOriginal ? 'bg-amber-300 text-black hover:bg-amber-200' : 'bg-white/10 hover:bg-white/20'}`}
              >
                {showOriginal ? 'Bản dịch' : 'Bản gốc'}
              </button>
              {/* Nút luôn nằm trên màn hình nên mở đúng trang đang đọc (nút ở đầu chương thì phải cuộn lên trang 1). */}
              <button type="button" onClick={() => switchReaderLayout('page')} className="rounded-full bg-white/10 px-2.5 py-1 font-semibold hover:bg-white/20 max-sm:min-h-10 max-sm:px-3">
                Sửa trang này
              </button>
              <button type="button" aria-label="Tùy chọn đọc" title="Tùy chọn đọc" onClick={() => setReaderPrefsOpen(true)} className="flex items-center justify-center rounded-full bg-white/10 p-1.5 hover:bg-white/20 max-sm:h-10 max-sm:w-10">
                <SlidersHorizontal className="h-3.5 w-3.5 max-sm:h-4 max-sm:w-4" />
              </button>
            </div>
          )}

          {readerPrefsOpen && stripReading && <ReaderSettingsPanel prefs={readerPrefs} onClose={() => setReaderPrefsOpen(false)} series={readerMangaId} nameSuggestions={nameSuggestions} />}

          <div className="hidden">
            <div
              className={`inline-flex w-full max-w-md flex-wrap rounded-full p-1 sm:w-auto ${
                theme === 'dark'
                  ? 'border border-zinc-800 bg-zinc-900/70'
                  : 'border border-zinc-200 bg-white/80'
              }`}
            >
              <button
                type="button"
                onClick={() => setTranslatorMode('image')}
                className={`flex-1 rounded-full px-5 py-2 text-sm font-semibold sm:flex-none ${
                  translatorMode === 'image'
                    ? theme === 'dark'
                      ? 'bg-white text-black'
                      : 'bg-zinc-900 text-white'
                    : theme === 'dark'
                    ? 'text-zinc-300'
                    : 'text-zinc-700'
                }`}
              >
                Hình ảnh
              </button>
              <button
                type="button"
                onClick={() => setTranslatorMode('text')}
                className={`flex-1 rounded-full px-5 py-2 text-sm font-semibold sm:flex-none ${
                  translatorMode === 'text'
                    ? theme === 'dark'
                      ? 'bg-white text-black'
                      : 'bg-zinc-900 text-white'
                    : theme === 'dark'
                    ? 'text-zinc-300'
                    : 'text-zinc-700'
                }`}
              >
                Văn bản
              </button>
              <button
                type="button"
                onClick={() => setTranslatorMode('history')}
                className={`flex-1 rounded-full px-5 py-2 text-sm font-semibold sm:flex-none ${translatorMode === 'history' ? (theme === 'dark' ? 'bg-white text-black' : 'bg-zinc-900 text-white') : (theme === 'dark' ? 'text-zinc-300' : 'text-zinc-700')}`}
              >
                Lịch sử
              </button>
            </div>
          </div>

          {translatorMode === 'history' ? (
            <TranslationHistory
              items={translationHistory}
              theme={theme}
              onDelete={deleteTranslationHistory}
              onClearAll={clearTranslationHistory}
              onSelect={(item) => {
                setTextUrl(item.url)
                setTextChapterTitle(item.title)
                setTextInput(item.originalText)
                setTextOutput(item.translatedText || item.originalText)
                setActiveHistoryId(item.id)
                setTranslationGlossary(Object.fromEntries(item.edits.map((edit) => [edit.source, edit.replacement])))
                setTranslatorMode('text')
              }}
            />
          ) : translatorMode === 'image' ? (
            <div className="grid min-h-screen items-start gap-6 xl:gap-8">
              <div className={showFetchedImages ? '' : 'hidden'}>
                {/* Phần nhập URL */}
                <div
                  className={`hidden rounded-3xl border p-4 backdrop-blur sm:p-6 ${
                    theme === 'dark'
                      ? 'border-zinc-800 bg-zinc-900/70'
                      : 'border-zinc-200 bg-white/85'
                  }`}
                >
                  <div className="mb-3 text-sm font-semibold">
                    Lấy ảnh từ URL
                  </div>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <input
                      type="url"
                      placeholder="Nhập URL Webtoon, MangaDex, BookWalker hoặc Manga Plus..."
                      value={mangaUrl}
                      onChange={(e) => setMangaUrl(e.target.value)}
                      className={`flex-1 rounded-xl border px-4 py-2 text-sm outline-none ${
                        theme === 'dark'
                          ? 'border-zinc-700 bg-black/40 text-white placeholder:text-zinc-500'
                          : 'border-zinc-300 bg-white text-zinc-900 placeholder:text-zinc-400'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => handleFetchFromUrl()}
                      disabled={isFetchingUrl}
                      className={`rounded-xl px-5 py-2 text-sm font-semibold whitespace-nowrap transition disabled:opacity-50 ${
                        theme === 'dark'
                          ? 'bg-white text-black hover:bg-zinc-200'
                          : 'bg-zinc-900 text-white hover:bg-zinc-800'
                      }`}
                    >
                      {isFetchingUrl ? 'Đang lấy...' : 'Lấy ảnh'}
                    </button>
                  </div>
                  {webtoonChapter && (
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => navigateWebtoonChapter(-1)}
                        disabled={isFetchingUrl || webtoonChapter.episodeNumber <= 1}
                        className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                          theme === 'dark'
                            ? 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                            : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200'
                        }`}
                      >
                        <ChevronLeft className="h-4 w-4" />
                        Chap trước
                      </button>
                      <span
                        className={`text-xs ${
                          theme === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
                        }`}
                      >
                        Chap {webtoonChapter.episodeNumber}
                      </span>
                      <button
                        type="button"
                        onClick={() => navigateWebtoonChapter(1)}
                        disabled={isFetchingUrl}
                        className={`inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold transition disabled:cursor-not-allowed disabled:opacity-40 ${
                          theme === 'dark'
                            ? 'bg-zinc-800 text-zinc-100 hover:bg-zinc-700'
                            : 'bg-zinc-100 text-zinc-800 hover:bg-zinc-200'
                        }`}
                      >
                        Chap sau
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                  <p className={`mt-2 text-xs ${
                    theme === 'dark' ? 'text-zinc-400' : 'text-zinc-500'
                  }`}>
                    Hỗ trợ Webtoon, MangaDex, BookWalker và Manga Plus
                  </p>
                </div>

                <UploadPanel
                  isDragging={isDragging}
                  images={images}
                  statusMessage={ocrText}
                  currentIndex={currentIndex}
                  sourceLanguage={sourceLanguage}
                  targetLanguage={targetLanguage}
                  isProcessing={isProcessing}
                  showManualUpload={false}
                  showFetchedImages={showFetchedImages}
                  theme={theme}
                  onDeletePage={deletePage}
                  onDragStateChange={setIsDragging}
                  onMergeImages={mergeImages}
                  onMovePage={movePage}
                  onDrop={handleDrop}
                  onUpload={handleUpload}
                  onSourceLanguageChange={setSourceLanguage}
                  onTargetLanguageChange={setTargetLanguage}
                  onSelectPage={selectPage}
                />
              </div>

              <div className="min-w-0 space-y-6 xl:space-y-8">
                {readerLayout === 'strip' ? (
                  <LongStripReader
                    images={images}
                    overlaysByImage={showOriginal ? NO_OVERLAYS_BY_IMAGE : namedOverlaysByImage}
                    pageStatus={pageStatus}
                    onVisibleIndexChange={handleStripVisibleIndex}
                    scrollRequest={stripScrollRequest}
                    prefs={readerPrefs}
                    light={readerLight}
                    onImageError={handleStripImageError}
                    footer={images.length > 0 && !isFetchingUrl ? (
                      <div className={`mt-6 rounded-2xl px-4 py-6 text-center ${chrome.card}`}>
                        {canLoadMoreImages ? (
                          <button type="button" onClick={() => void loadNextImageBatch()} className={`rounded-xl px-5 py-2 text-sm font-semibold ${chrome.primary}`}>
                            Tải thêm ảnh
                          </button>
                        ) : (
                          <>
                            <p className={`text-sm ${chrome.muted}`}>
                              Hết {mangaDexNavigation?.chapter || readerChapter ? `chương ${mangaDexNavigation?.chapter || readerChapter}` : 'chương'}
                            </p>
                            <div className="mt-4 grid grid-cols-3 items-center gap-2 text-sm font-semibold">
                              <button type="button" onClick={() => void navigateWebtoonChapter(-1)} className={`rounded-xl px-3 py-2 ${chrome.button}`}>‹ Chương trước</button>
                              {readerMangaId ? <Link href={`/manga/${readerMangaId}`} className={`rounded-xl px-3 py-2 ${chrome.button}`}>Mục lục</Link> : <button type="button" onClick={() => window.history.back()} className={`rounded-xl px-3 py-2 ${chrome.button}`}>Mục lục</button>}
                              <button type="button" onClick={() => void navigateWebtoonChapter(1)} className={`rounded-xl px-3 py-2 ${chrome.primary}`}>Chương sau ›</button>
                            </div>
                            <div className="mt-4 flex justify-center">
                              <ReportChapterButton info={reportInfo} onDone={showToast} className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-semibold ${readerLight ? 'text-[#4a5060] hover:bg-[#eef0f4] hover:text-[#4b43c9]' : 'text-zinc-400 hover:bg-zinc-800 hover:text-white'}`} />
                            </div>
                          </>
                        )}
                      </div>
                    ) : null}
                  />
                ) : (
                <PreviewCanvas
                  imagesLength={images.length}
                  theme={theme}
                  canvasRef={canvasRef}
                  currentOverlays={showOriginal ? NO_OVERLAYS : currentOverlays}
                  activeEditorRegion={activeEditorRegion}
                  activeOverlayId={activeOverlayId}
                  editorSentence={editorSentence}
                  editorTranslation={editorTranslation}
                  selection={selection}
                  hoveredOverlayId={hoveredOverlayId}
                  isSelecting={isSelecting}
                  manualScanEnabled={manualScanEnabled}
                  isUpdatingOverlay={isUpdatingOverlay}
                  onPointerDown={handleMouseDown}
                  onPointerMove={handleMouseMove}
                  onPointerUp={handleMouseUp}
                  onScanSelection={scanSelection}
                  onClearSelection={clearSelection}
                  onCloseOverlayEditor={closeOverlayEditor}
                  onApplyOverlaySentence={
                    applyOverlaySentence
                  }
                  onSaveEditedTranslation={
                    saveEditedTranslation
                  }
                  onEditorSentenceChange={
                    setEditorSentence
                  }
                  onEditorTranslationChange={
                    setEditorTranslation
                  }
                  onSelectionMoveStart={startMoveSelection}
                  onSelectionResizeStart={
                    startResizeSelection
                  }
                  onOverlayHover={setHoveredOverlayId}
                  onOverlaySelect={selectOverlay}
                  onDeleteOverlay={deleteOverlay}
                  onPreviousPage={() => changeReaderPage(-1)}
                  onNextPage={() => changeReaderPage(1)}
                  onSelectPage={selectPage}
                  getOverlayStyle={getOverlayStyle}
                  getPatchStyle={getPatchStyle}
                  getOverlayEditorStyle={
                    getOverlayEditorStyle
                  }
                />
                )}
                <ImageControlBar
                  mangaUrl={mangaUrl}
                  onMangaUrlChange={setMangaUrl}
                  onFetch={() => void handleFetchFromUrl()}
                  chapterList={mangaDexChapterList}
                  onChapterSelect={(chapter) => {
                    const chapterUrl = 'https://mangadex.org/chapter/' + chapter.id
                    setMangaUrl(chapterUrl)
                    void handleFetchFromUrl(chapterUrl, true)
                  }}
                  isFetching={isFetchingUrl}
                  isTextMode={false}
                  sourceLanguage={sourceLanguage}
                  targetLanguage={targetLanguage}
                  onSourceLanguageChange={setSourceLanguage}
                  onTargetLanguageChange={setTargetLanguage}
                  theme={theme}
                  onPreviousPage={() => goToAdjacentPage(-1)}
                  onNextPage={() => goToAdjacentPage(1)}
                  manualScanEnabled={manualScanEnabled}
                  onManualScanToggle={toggleManualScan}
                  mergeImagesEnabled={mergeImagesEnabled}
                  onMergeImagesToggle={toggleMergeImages}
                />
              </div>
            </div>
          ) : (
            <div className="grid min-h-screen items-start">
              <div className="min-w-0 space-y-6 xl:space-y-8">
                <TextTranslatePanel
                  inputText={textInput}
                  outputText={textOutput}
                  textChunkMappings={textChunkMappings}
                  isTranslating={isTranslatingText}
                  translationProgress={textTranslationProgress}
                  targetLanguage={textTargetLanguage}
                  translationModel={textTranslationModel}
                  theme={theme}
                  textUrl={textUrl}
                  chapterTitle={textChapterTitle}
                  isFetchingUrl={isFetchingTextUrl}
                  onTextUrlChange={setTextUrl}
                  onOutputChange={setTextOutput}
                  onFetchUrl={() => void handleFetchTextFromUrl()}
                  onTargetLanguageChange={setTextTargetLanguage}
                  onTranslationModelChange={setTextTranslationModel}
                  onTranslate={() => void handleTranslateOnly()}
                  glossary={translationGlossary}
                  onGlossarySave={saveGlossary}
                  onGlossaryClear={clearGlossary}
                  onGlossaryAdd={addGlossaryEntry}
                  onOpenGlossary={() => setGlossaryOpenRequest((value) => value + 1)}
                />
                <div className={`hidden flex min-h-[calc(100vh-5rem)] items-center justify-center rounded-3xl border p-6 text-center ${theme === 'dark' ? 'border-zinc-800 bg-zinc-900/70 text-zinc-500' : 'border-zinc-200 bg-white/85 text-zinc-500'}`}>
                  <div>
                    <div className="text-lg font-semibold">Đang tải ảnh...</div>
                  </div>
                </div>
                <ImageControlBar
                  mangaUrl={translatorMode === 'text' ? textUrl : mangaUrl}
                  onMangaUrlChange={translatorMode === 'text' ? setTextUrl : setMangaUrl}
                  onFetch={() => void (translatorMode === 'text' ? handleFetchTextFromUrl() : handleFetchFromUrl())}
                  chapterList={translatorMode === 'text' ? [] : mangaDexChapterList}
                  onChapterSelect={(chapter) => {
                    const chapterUrl = 'https://mangadex.org/chapter/' + chapter.id
                    setMangaUrl(chapterUrl)
                    void handleFetchFromUrl(chapterUrl, true)
                  }}
                  isFetching={translatorMode === 'text' ? isFetchingTextUrl : isFetchingUrl}
                  isTextMode={translatorMode === 'text'}
                  sourceLanguage={sourceLanguage}
                  targetLanguage={targetLanguage}
                  onSourceLanguageChange={setSourceLanguage}
                  onTargetLanguageChange={setTargetLanguage}
                  theme={theme}
                  onPreviousPage={() => changeReaderPage(-1)}
                  onNextPage={() => changeReaderPage(1)}
                  manualScanEnabled={manualScanEnabled}
                  onManualScanToggle={toggleManualScan}
                  mergeImagesEnabled={mergeImagesEnabled}
                  onMergeImagesToggle={toggleMergeImages}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 right-4 z-[10000] max-w-[calc(100vw-2rem)] rounded-2xl border px-4 py-3 text-sm font-medium shadow-2xl backdrop-blur sm:bottom-6 sm:right-6 sm:max-w-sm ${
            toast.type === 'success'
              ? 'border-emerald-400/30 bg-emerald-950/90 text-emerald-100'
              : toast.type === 'error'
                ? 'border-red-400/30 bg-red-950/90 text-red-100'
                : 'border-zinc-700 bg-zinc-950/95 text-zinc-100'
          }`}
        >
          {toast.message}
        </div>
      )}

      {hasMounted && (
        <div className="hidden fixed bottom-4 right-4 z-40 sm:bottom-6 sm:right-6">
          {isGuideOpen && (
            <div className={`mb-3 w-[min(20rem,calc(100vw-2rem))] rounded-3xl border p-3 shadow-2xl backdrop-blur-xl ${theme === 'dark' ? 'border-white/20 bg-zinc-950/55 text-zinc-100' : 'border-black/15 bg-white/60 text-zinc-900'}`}>
              <div className="mb-2 flex items-center justify-between px-1">
                <div className="flex items-center gap-2 text-sm font-bold"><Settings className="h-4 w-4" /> Tùy chọn hiển thị</div>
                <button type="button" onClick={() => setIsGuideOpen(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white" aria-label="Đóng tùy chọn"><X className="h-4 w-4" /></button>
              </div>
              <div className="space-y-2 text-sm">
                <button type="button" onClick={() => setShowFetchedImages((value) => !value)} className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left ${showFetchedImages ? 'border-white bg-white text-black' : theme === 'dark' ? 'border-white bg-black text-white' : 'border-black bg-white text-black'}`}>
                  <span>Ảnh đã lấy</span><span className="text-xs opacity-70">{images.length} ảnh · {showFetchedImages ? 'Đang hiện' : 'Đang ẩn'}</span>
                </button>
              </div>
            </div>
          )}
          {false && isGuideOpen && (
            <div
              className={`mb-3 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-3xl border shadow-2xl ${
                theme === 'dark'
                  ? 'border-zinc-700 bg-zinc-950 text-zinc-100'
                  : 'border-zinc-200 bg-white text-zinc-900'
              }`}
            >
              <div
                className={`flex items-center justify-between px-4 py-3 ${
                  theme === 'dark' ? 'bg-zinc-900' : 'bg-zinc-50'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-bold">
                  <BookOpen className="h-4 w-4" />
                  Hướng dẫn sử dụng
                </div>
                <button
                  type="button"
                  onClick={closeGuide}
                  aria-label="Đóng hướng dẫn"
                  className={`rounded-full p-1 transition ${
                    theme === 'dark'
                      ? 'text-zinc-400 hover:bg-zinc-800 hover:text-white'
                      : 'text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900'
                  }`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="max-h-[min(70vh,34rem)] space-y-4 overflow-y-auto px-4 py-4 text-xs leading-relaxed sm:text-sm">
                <section>
                  <h2 className="mb-1 font-bold">Readora hỗ trợ gì?</h2>
                  <p className={theme === 'dark' ? 'text-zinc-300' : 'text-zinc-600'}>
                    Hiện tại Readora hỗ trợ lấy ảnh chương từ <strong>Webtoon</strong>, <strong>MangaDex</strong>, <strong>BookWalker</strong> và <strong>Manga Plus</strong>.
                    Các trang khác chưa được hỗ trợ ổn định.
                  </p>
                </section>

                <section>
                  <h2 className="mb-1 font-bold">Dịch văn bản</h2>
                  <p className={theme === 'dark' ? 'text-zinc-300' : 'text-zinc-600'}>
                    Dán URL chương, nhấn “Lấy nội dung”, chọn đúng ngôn ngữ gốc và ngôn ngữ đích, rồi nhấn “Dịch”. Nội dung bản dịch sẽ hiển thị ở khung bên phải.
                  </p>
                </section>

                <section>
                  <h2 className="mb-1 font-bold">Theo từng nguồn</h2>
                  <ul className={`space-y-1 pl-4 ${theme === 'dark' ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    <li className="list-disc"><strong>Webtoon:</strong> dán link chapter, sau đó dùng nút chap trước/chap sau để chuyển chương.</li>
                    <li className="list-disc"><strong>MangaDex:</strong> dán link chapter để lấy toàn bộ ảnh của chapter.</li>
                    <li className="list-disc"><strong>Ảnh:</strong> tải ảnh lên hoặc kéo thả ảnh trực tiếp vào khu vực tải ảnh.</li>
                    <li className="list-disc"><strong>Văn bản:</strong> dán URL chương từ Faloo, Qidian hoặc AliceSW để lấy nội dung rồi dịch.</li>
                  </ul>
                </section>

                <section>
                  <h2 className="mb-1 font-bold">Cách dịch ảnh tốt nhất</h2>
                  <ol className={`space-y-1 pl-4 ${theme === 'dark' ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    <li className="list-decimal">Chọn ảnh cần dịch.</li>
                    <li className="list-decimal">Nhấp vào ảnh để mở vùng quét.</li>
                    <li className="list-decimal">Kéo khung bao phủ toàn bộ khung thoại hoặc ô chữ.</li>
                    <li className="list-decimal">Nhấn <strong>Quét</strong>, kiểm tra bản dịch rồi áp dụng lên ảnh.</li>
                  </ol>
                </section>

                <section className={`rounded-2xl px-3 py-2 ${
                  theme === 'dark' ? 'bg-amber-950/40 text-amber-100' : 'bg-amber-50 text-amber-900'
                }`}>
                  <h2 className="mb-1 font-bold">Mẹo để dịch chính xác hơn</h2>
                  <p>
                    Hãy quét <strong>hết khung thoại của nhân vật</strong>, gồm cả các dòng chữ ở mép trong.
                    Không nên quét quá nhỏ hoặc cắt mất chữ. Ảnh càng rõ và khung quét càng đầy đủ thì OCR và bản dịch càng tốt.
                  </p>
                </section>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-3">
          {(activeHistoryId !== null || textInput.trim()) && (
            <TranslationGlossaryManager entries={translationGlossary} theme={theme} onSave={saveGlossary} onClear={clearGlossary} openRequest={glossaryOpenRequest} showTrigger={false} />
          )}
          <button
            type="button"
            onClick={() => setIsGuideOpen((open) => !open)}
            aria-label="Mở hướng dẫn sử dụng"
            className={`flex h-12 w-12 items-center justify-center rounded-full border shadow-xl transition hover:scale-105 ${
              theme === 'dark'
                ? 'border-white bg-white text-black hover:bg-zinc-200'
                : 'border-black bg-black text-white hover:bg-zinc-800'
            }`}
          >
            <Settings className="h-5 w-5" />
          </button>
          </div>
        </div>
      )}

      <input
        id="floating-image-upload"
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleUpload}
      />
      <button
        type="button"
        onClick={() => document.getElementById('floating-image-upload')?.click()}
        aria-label="Trở lại đầu trang"
        className={`hidden fixed bottom-20 right-4 z-40 h-12 w-12 items-center justify-center rounded-full shadow-xl transition hover:scale-105 sm:bottom-24 sm:right-6 ${
          theme === 'dark'
            ? 'bg-zinc-800 text-white hover:bg-zinc-700'
            : 'bg-white text-zinc-900 hover:bg-zinc-100'
        }`}
      >
        <Upload className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        aria-label="Trở lại đầu trang"
        title="Trở lại đầu trang"
        className={`fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full shadow-xl transition hover:scale-105 sm:bottom-6 sm:right-6 ${
          theme === 'dark'
            ? 'bg-zinc-800 text-white hover:bg-zinc-700'
            : 'bg-white text-zinc-900 hover:bg-zinc-100'
        }`}
      >
        <ArrowUp className="h-5 w-5" />
      </button>
    </main>
  )
}

// Trang đọc + dịch. app/page.tsx nạp động file này (next/dynamic) chỉ khi có ?reader=1,
// để trang chủ không phải tải hook dịch và các thư viện OCR/AI đi kèm.
export default function ReaderPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#151515]" />}>
      <ReaderPageContent />
    </Suspense>
  )
}
