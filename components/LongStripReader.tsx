'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { computeOverlayStyles, computePatchStyle, overlayLines, type Size } from '@/components/overlayLayout'
import { computeOverlayPaint } from '@/components/overlayPaint'
import type { TranslationOverlay, UploadedImage } from '@/components/types'
import { DEFAULT_READER_PREFS, readerFontFamily, readerFontWeight, readerMaxWidth, type ReaderPrefs } from '@/lib/readerPrefs'

export type StripPageStatus = 'translating' | 'done'

type StripPageProps = {
  image: UploadedImage
  index: number
  overlays: TranslationOverlay[]
  status?: StripPageStatus
  eager: boolean
  fontFamily: string
  fontWeight: number
  fontScale: number
  // Tăng khi phông web tải xong: đo lại chữ bằng đúng phông (trước đó canvas đo bằng phông dự phòng).
  fontEpoch: number
  registerRef: (index: number, element: HTMLDivElement | null) => void
  onImageError?: (index: number, manual: boolean) => void
}

const EMPTY_OVERLAYS: TranslationOverlay[] = []
const EMPTY_SIZE: Size = { width: 0, height: 0 }
// Nhớ kích thước gốc của ảnh đã tải: khi khung cuộn dọc được dựng lại (đổi chế độ),
// các trang có ngay chiều cao đúng nên cuộn tới trang đang đọc không bị lệch.
const naturalSizeCache = new Map<string, Size>()

// Ảnh qua /api/image-proxy là cùng nguồn: đặt crossOrigin giống loadImageOnce trong hook
// để trình duyệt dùng chung một bản cache cho cả hiển thị lẫn OCR (không tải 2 lần).
// Ảnh khác nguồn không có header CORS nên không được đặt crossOrigin.
const crossOriginFor = (url: string) => (url.startsWith('/') ? 'anonymous' : undefined)

const StripPage = memo(function StripPage({ image, index, overlays, status, eager, fontFamily, fontWeight, fontScale, fontEpoch, registerRef, onImageError }: StripPageProps) {
  const imageRef = useRef<HTMLImageElement | null>(null)
  // Ảnh lỗi (link máy chủ ảnh hết hạn / máy chủ hỏng): nhớ link đã lỗi; link mới về thì tự hết lỗi.
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const [retryNonce, setRetryNonce] = useState(0)
  const failed = failedUrl === image.url
  const src = retryNonce ? `${image.url}${image.url.includes('?') ? '&' : '?'}retry=${retryNonce}` : image.url
  const [naturalSize, setNaturalSize] = useState<Size>(() => naturalSizeCache.get(image.url) ?? EMPTY_SIZE)
  const [displaySize, setDisplaySize] = useState<Size>(EMPTY_SIZE)

  useEffect(() => {
    const element = imageRef.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setDisplaySize((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const rememberNaturalSize = useCallback((element: HTMLImageElement) => {
    const size = { width: element.naturalWidth, height: element.naturalHeight }
    naturalSizeCache.set(image.url, size)
    setNaturalSize((previous) =>
      previous.width === size.width && previous.height === size.height ? previous : size)
  }, [image.url])

  // Ảnh có thể đã nằm trong cache và tải xong trước khi React gắn onLoad.
  useEffect(() => {
    const element = imageRef.current
    if (element?.complete && element.naturalWidth) rememberNaturalSize(element)
  }, [rememberNaturalSize])

  const overlayStyles = useMemo(
    () => {
      const styles = computeOverlayStyles(overlays, naturalSize, displaySize, { fontFamily, fontScale, fontWeight, fitBubble: true })
      return overlays.map((overlay, index) => ({
        overlay,
        style: styles[index],
        patchStyle: computePatchStyle(overlay, naturalSize, displaySize),
      }))
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fontEpoch chỉ để tính lại khi phông tải xong
    [overlays, naturalSize, displaySize, fontFamily, fontScale, fontWeight, fontEpoch],
  )

  return (
    <div
      ref={(element) => registerRef(index, element)}
      data-page-index={index}
      className={`relative w-full ${naturalSize.width ? '' : 'bg-zinc-900 group-data-[light=true]/strip:bg-[#e6e8ef]'}`}
      // Chừa chỗ theo đúng tỉ lệ ảnh (hoặc 2:3 khi chưa biết) để thanh cuộn không nhảy.
      style={{ aspectRatio: naturalSize.width ? `${naturalSize.width} / ${naturalSize.height}` : '2 / 3' }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- ảnh truyện qua proxy, không qua next/image để tránh tốn quota tối ưu ảnh */}
      <img
        ref={imageRef}
        src={src}
        alt={`Trang ${index + 1}`}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={index === 0 ? 'high' : 'auto'}
        decoding="async"
        crossOrigin={crossOriginFor(image.url)}
        draggable={false}
        onLoad={(event) => {
          setFailedUrl(null)
          rememberNaturalSize(event.currentTarget)
        }}
        onError={() => {
          setFailedUrl(image.url)
          onImageError?.(index, false)
        }}
        className={`block h-auto w-full select-none ${failed ? 'invisible' : ''}`}
      />

      {failed && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-zinc-900 px-4 text-center text-sm text-zinc-300 group-data-[light=true]/strip:bg-[#e6e8ef] group-data-[light=true]/strip:text-[#4a5060]">
          <span>Không tải được trang {index + 1}.</span>
          <button
            type="button"
            onClick={() => {
              setFailedUrl(null)
              setRetryNonce((value) => value + 1)
              onImageError?.(index, true)
            }}
            className="rounded-full bg-white px-4 py-1.5 font-semibold text-black hover:bg-zinc-200 group-data-[light=true]/strip:bg-[#4b43c9] group-data-[light=true]/strip:text-white group-data-[light=true]/strip:hover:bg-[#3b34a8]"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Miếng vá xóa chữ gốc nằm dưới ô dịch. */}
      {overlayStyles.map(({ overlay, style, patchStyle }) =>
        style && overlay.patch && patchStyle ? (
          // eslint-disable-next-line @next/next/no-img-element -- ảnh data URL nhỏ tạo trên trình duyệt
          <img
            key={`patch-${overlay.id}`}
            src={overlay.patch.url}
            alt=""
            aria-hidden
            data-erase-mode={overlay.patch.mode}
            draggable={false}
            className="pointer-events-none absolute z-[5] select-none"
            style={patchStyle}
          />
        ) : null)}

      {overlayStyles.map(({ overlay, style }) => {
        if (!style) return null
        return (
          <div
            key={overlay.id}
            className="pointer-events-none absolute z-10 overflow-hidden"
            style={{ ...computeOverlayPaint(overlay), ...style }}
          >
            <div
              className={`flex items-center justify-center text-center leading-[1.15] ${
                overlay.textBox ? 'h-fit w-fit max-w-full p-0' : 'h-full w-full px-4 py-2'
              }`}
              style={{ overflowWrap: 'anywhere', wordBreak: 'break-word' }}
            >
              {overlayLines.get(style) ?? overlay.translatedText}
            </div>
          </div>
        )
      })}

      {status === 'translating' && (
        <div className="pointer-events-none absolute right-2 top-2 z-20 rounded-full bg-black/70 px-3 py-1 text-xs font-medium text-white">
          Đang dịch…
        </div>
      )}
    </div>
  )
})

type Props = {
  images: UploadedImage[]
  overlaysByImage: Record<string, TranslationOverlay[]>
  pageStatus: Record<string, StripPageStatus>
  onVisibleIndexChange: (index: number) => void
  scrollRequest: { index: number; nonce: number; behavior?: ScrollBehavior } | null
  footer?: ReactNode
  prefs?: ReaderPrefs
  // Đợt 6E: nền đọc sáng thì ô giữ chỗ / ảnh lỗi đổi sang màu sáng (dùng nhóm Tailwind group/strip, không cần truyền xuống từng trang).
  light?: boolean
  onImageError?: (index: number, manual: boolean) => void
}

// Chế độ đọc cuộn dọc: mọi trang nối liền nhau như web truyện thường thấy.
// Mỗi trang tự tính vị trí chữ dịch theo kích thước của chính nó.
export default function LongStripReader({
  images, overlaysByImage, pageStatus, onVisibleIndexChange, scrollRequest, footer, prefs = DEFAULT_READER_PREFS, light = false, onImageError,
}: Props) {
  const pageRefs = useRef<Array<HTMLDivElement | null>>([])
  const lastVisibleRef = useRef(-1)
  const fontFamily = readerFontFamily(prefs)
  const fontWeight = readerFontWeight(prefs)
  const [fontEpoch, setFontEpoch] = useState(0)
  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts) return
    let cancelled = false
    document.fonts.load(`${fontWeight} 16px ${fontFamily}`, 'Tiếng Việt').then(() => {
      if (!cancelled) setFontEpoch((value) => value + 1)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [fontFamily, fontWeight])

  const registerRef = useCallback((index: number, element: HTMLDivElement | null) => {
    pageRefs.current[index] = element
  }, [])

  // Trang "đang đọc" = trang cuối cùng có mép trên đã đi qua 30% chiều cao màn hình.
  // Chạy lại khi sang chương khác (ảnh đầu đổi) để báo trang đang xem về đúng vị trí.
  const firstImageId = images[0]?.id
  useEffect(() => {
    lastVisibleRef.current = -1
    let frame = 0
    const update = () => {
      frame = 0
      const line = window.innerHeight * 0.3
      let visible = 0
      for (let index = 0; index < images.length; index += 1) {
        const element = pageRefs.current[index]
        if (!element) continue
        if (element.getBoundingClientRect().top <= line) visible = index
        else break
      }
      if (visible !== lastVisibleRef.current) {
        lastVisibleRef.current = visible
        onVisibleIndexChange(visible)
      }
    }
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [firstImageId, images.length, onVisibleIndexChange])

  useEffect(() => {
    if (!scrollRequest) return
    pageRefs.current[scrollRequest.index]?.scrollIntoView({ behavior: scrollRequest.behavior ?? 'smooth', block: 'start' })
  }, [scrollRequest])

  if (images.length === 0) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-lg font-semibold text-zinc-500">
        Đang tải ảnh...
      </div>
    )
  }

  return (
    <div data-light={light} className="group/strip mx-auto flex w-full flex-col pb-28" style={{ maxWidth: readerMaxWidth(prefs), rowGap: prefs.gap }}>
      {images.map((image, index) => (
        <StripPage
          key={image.id}
          image={image}
          index={index}
          overlays={overlaysByImage[image.id] ?? EMPTY_OVERLAYS}
          status={pageStatus[image.id]}
          eager={index < 2}
          fontFamily={fontFamily}
          fontWeight={fontWeight}
          fontScale={prefs.fontScale}
          fontEpoch={fontEpoch}
          registerRef={registerRef}
          onImageError={onImageError}
        />
      ))}
      {footer}
    </div>
  )
}
