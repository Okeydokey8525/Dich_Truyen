import type {
  SelectionRect,
  TranslationOverlay,
} from '@/components/types'
import { useEffect } from 'react'
import { computeOverlayPaint } from '@/components/overlayPaint'
import { overlayLines } from '@/components/overlayLayout'

type ResizeHandle =
  | 'n'
  | 's'
  | 'e'
  | 'w'
  | 'ne'
  | 'nw'
  | 'se'
  | 'sw'

type PreviewCanvasProps = {
  imagesLength: number
  theme: 'dark' | 'light'
  canvasRef: React.RefObject<HTMLCanvasElement | null>
  currentOverlays: TranslationOverlay[]
  activeEditorRegion: SelectionRect | null
  activeOverlayId: string | null
  editorSentence: string
  editorTranslation: string
  selection: SelectionRect
  hoveredOverlayId: string | null
  isSelecting: boolean
  manualScanEnabled: boolean
  isUpdatingOverlay: boolean
  onPointerDown: (
    e: React.PointerEvent<HTMLDivElement>
  ) => void
  onPointerMove: (
    e: React.PointerEvent<HTMLDivElement>
  ) => void
  onPointerUp: () => void
  onScanSelection: () => void
  onClearSelection: () => void
  onCloseOverlayEditor: () => void
  onApplyOverlaySentence: () => void
  onSaveEditedTranslation: () => void
  onEditorSentenceChange: (value: string) => void
  onEditorTranslationChange: (value: string) => void
  onSelectionMoveStart: (
    e: React.PointerEvent<HTMLDivElement>
  ) => void
  onSelectionResizeStart: (
    handle: ResizeHandle,
    e: React.PointerEvent<HTMLDivElement>
  ) => void
  onOverlayHover: (id: string | null) => void
  onOverlaySelect: (overlayId: string) => void
  onDeleteOverlay: (overlayId: string) => void
  onPreviousPage: () => void
  onNextPage: () => void
  onSelectPage: (index: number) => void
  getOverlayStyle: (
    overlay: TranslationOverlay
  ) =>
    | {
        left: number
        top: number
        width: number
        height: number
        fontSize: string
      }
    | null
  getPatchStyle?: (
    overlay: TranslationOverlay
  ) => { left: number; top: number; width: number; height: number } | null
  getOverlayEditorStyle: (
    region: SelectionRect
  ) =>
    | {
        left: number
        top: number
        width: number
        maxHeight: number
        overflowY: 'auto'
      }
    | null
}

export default function PreviewCanvas({
  imagesLength,
  theme,
  canvasRef,
  currentOverlays,
  activeEditorRegion,
  activeOverlayId,
  editorSentence,
  editorTranslation,
  selection,
  hoveredOverlayId,
  isSelecting,
  manualScanEnabled,
  isUpdatingOverlay,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onScanSelection,
  onClearSelection,
  onCloseOverlayEditor,
  onApplyOverlaySentence,
  onSaveEditedTranslation,
  onEditorSentenceChange,
  onEditorTranslationChange,
  onSelectionMoveStart,
  onSelectionResizeStart,
  onOverlayHover,
  onOverlaySelect,
  onDeleteOverlay,
  onPreviousPage,
  onNextPage,
  onSelectPage,
  getOverlayStyle,
  getPatchStyle,
  getOverlayEditorStyle,
}: PreviewCanvasProps) {
  
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      // Canvas đổi kích thước bằng CSS khi Fit; báo cho hook cập nhật lại
      // displaySize để mọi overlay vẫn dùng đúng tọa độ ảnh gốc.
      window.dispatchEvent(new Event('resize'))
    })
    return () => window.cancelAnimationFrame(frame)
  }, [])
  const showSelection =
    selection.width > 0 && selection.height > 0
  const stopPointerEvent = (e: React.SyntheticEvent<HTMLElement>) => {
    e.stopPropagation()
  }
  const handles: Array<{
    key: ResizeHandle
    className: string
    cursor: string
  }> = [
    {
      key: 'nw',
      className: '-left-3 -top-3 h-8 w-8',
      cursor: 'cursor-nwse-resize',
    },
    {
      key: 'ne',
      className: '-right-3 -top-3 h-8 w-8',
      cursor: 'cursor-nesw-resize',
    },
    {
      key: 'se',
      className: '-bottom-3 -right-3 h-8 w-8',
      cursor: 'cursor-nwse-resize',
    },
    {
      key: 'sw',
      className: '-bottom-3 -left-3 h-8 w-8',
      cursor: 'cursor-nesw-resize',
    },
  ]
  const editorStyle = activeEditorRegion
    ? getOverlayEditorStyle(activeEditorRegion)
    : null
  const overlayStyles = currentOverlays.map((overlay) => ({ overlay, style: getOverlayStyle(overlay) }))

  return (
    <div
      className={`relative min-h-[calc(100vh-5rem)] overflow-auto border bg-[#151515] shadow-2xl ${
        theme === 'dark'
          ? 'border-zinc-800 bg-zinc-900/70'
          : 'border-zinc-200 bg-white/85'
      }`}
    >
      {imagesLength === 0 ? (
        <div className="flex min-h-[calc(100vh-5rem)] flex-col items-center justify-center px-6 text-center text-zinc-500">
          <div className="mb-2 text-lg font-semibold">
            Đang tải ảnh...
          </div>
        </div>
      ) : (
        <div
          className={`relative mx-auto block w-fit max-w-full select-none ${manualScanEnabled ? 'touch-none' : 'touch-pan-y'}`}
          onPointerDown={manualScanEnabled ? onPointerDown : undefined}
          onPointerMove={manualScanEnabled ? onPointerMove : undefined}
          onPointerUp={manualScanEnabled ? onPointerUp : undefined}
          onPointerCancel={manualScanEnabled ? onPointerUp : undefined}
        >
          <canvas
            ref={canvasRef}
            className={`mx-auto block h-auto max-w-full cursor-crosshair ${manualScanEnabled ? 'touch-none' : 'touch-pan-y'}`}
          />

          <button
            type="button"
            aria-label="Ảnh trước"
            onPointerDown={stopPointerEvent}
            onClick={onPreviousPage}
            className="absolute inset-y-12 left-0 z-10 w-1/5 cursor-w-resize disabled:cursor-default"
          />
          <button
            type="button"
            aria-label="Ảnh tiếp theo"
            onPointerDown={stopPointerEvent}
            onClick={onNextPage}
            className="absolute inset-y-12 right-0 z-10 w-1/5 cursor-e-resize disabled:cursor-default"
          />

          {showSelection && (
            <>
              <div className="pointer-events-none absolute inset-0 rounded-2xl bg-black/55" />

              <div
                className="pointer-events-none absolute border border-white/50 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]"
                style={{
                  left: selection.x,
                  top: selection.y,
                  width: selection.width,
                  height: selection.height,
                }}
              />

              <div
                className="absolute z-20"
                style={{
                  left: selection.x,
                  top: selection.y,
                  width: selection.width,
                  height: selection.height,
                }}
                onPointerDown={stopPointerEvent}
              >
                <div
                  className="absolute inset-0 cursor-move"
                  onPointerDown={onSelectionMoveStart}
                />

                {[ 
                  'left-0 top-0 border-l-[3px] border-t-[3px] rounded-tl-2xl',
                  'right-0 top-0 border-r-[3px] border-t-[3px] rounded-tr-2xl',
                  'bottom-0 left-0 border-b-[3px] border-l-[3px] rounded-bl-2xl',
                  'bottom-0 right-0 border-b-[3px] border-r-[3px] rounded-br-2xl',
                ].map((corner) => (
                  <div
                    key={corner}
                    className={`pointer-events-none absolute h-10 w-10 border-white ${corner}`}
                  />
                ))}

                {handles.map((handle) => (
                  <div
                    key={handle.key}
                    className={`absolute ${handle.className} ${handle.cursor} bg-transparent`}
                    onPointerDown={(e) =>
                      onSelectionResizeStart(
                        handle.key,
                        e
                      )
                    }
                  />
                ))}

                <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
                  <div className="rounded-full border border-white/20 bg-black/65 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.24em] text-white/90">
                    Quét vùng chọn
                  </div>
                </div>

                <div className="absolute -bottom-14 left-1/2 flex -translate-x-1/2 gap-3">
                  <button
                    type="button"
                    onMouseDown={stopPointerEvent}
                    onClick={onClearSelection}
                    className="rounded-full border border-white/20 bg-black/80 px-4 py-2 text-xs font-semibold text-white backdrop-blur"
                  >
                    Bỏ chọn
                  </button>
                  <button
                    type="button"
                    onMouseDown={stopPointerEvent}
                    onClick={onScanSelection}
                    className="rounded-full border border-white/10 bg-white px-5 py-2 text-xs font-bold uppercase tracking-[0.18em] text-black shadow-[0_8px_24px_rgba(255,255,255,0.28)]"
                  >
                    Quét
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Miếng vá xóa chữ gốc nằm dưới ô dịch. */}
          {overlayStyles.map(({ overlay, style }) => {
            const patchStyle = style && overlay.patch ? getPatchStyle?.(overlay) : null
            if (!overlay.patch || !patchStyle) return null
            return (
              // eslint-disable-next-line @next/next/no-img-element -- ảnh data URL nhỏ tạo trên trình duyệt
              <img
                key={`patch-${overlay.id}`}
                src={overlay.patch.url}
                alt=""
                aria-hidden
                draggable={false}
                className="pointer-events-none absolute z-10 select-none"
                style={patchStyle}
              />
            )
          })}

          {overlayStyles.map(({ overlay, style }) => {
            if (!style) return null

            return (
              <div
                key={overlay.id}
                className={`absolute z-20 cursor-pointer overflow-hidden ${
                  overlay.id === activeOverlayId ? 'z-30 ring-2 ring-fuchsia-400/80' : ''
                }`}
                style={{ ...computeOverlayPaint(overlay), ...style }}
                onClick={() =>
                  onOverlaySelect(overlay.id)
                }
                onMouseEnter={() =>
                  onOverlayHover(overlay.id)
                }
                onMouseLeave={() =>
                  onOverlayHover(null)
                }
                onMouseDown={stopPointerEvent}
                onPointerDown={(event) => {
                  event.stopPropagation()
                  onOverlaySelect(overlay.id)
                }}
                title={overlay.sentenceText}
              >
                <div
                  className={`flex items-center justify-center text-center leading-[1.15] ${
                    overlay.textBox ? 'h-fit w-fit max-w-full p-0' : 'h-full w-full px-4 py-2'
                  }`}
                  style={{
                    overflowWrap: 'anywhere',
                    wordBreak: 'break-word',
                  }}
                >
                  {overlayLines.get(style) ?? overlay.translatedText}
                </div>
              </div>
            )
          })}

          {activeEditorRegion && editorStyle && (
            <div
              className={`absolute z-30 rounded-2xl border p-3 shadow-2xl ${
                theme === 'dark'
                  ? 'border-white/10 bg-zinc-950/92 text-white'
                  : 'border-zinc-200 bg-white/95 text-zinc-900'
              }`}
              style={editorStyle}
              onMouseDown={stopPointerEvent}
              onPointerDown={stopPointerEvent}
            >
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-xs font-semibold uppercase tracking-[0.2em] text-zinc-400">
                  Sentence
                </div>
                <button
                  type="button"
                  onMouseDown={stopPointerEvent}
                  onPointerDown={stopPointerEvent}
                  onClick={onCloseOverlayEditor}
                  className={`h-7 w-7 rounded-full text-sm ${
                    theme === 'dark'
                      ? 'bg-white/5 text-white'
                      : 'bg-zinc-100 text-zinc-800'
                  }`}
                >
                  x
                </button>
              </div>

              <textarea
                value={editorSentence}
                onChange={(e) =>
                  onEditorSentenceChange(
                    e.target.value
                  )
                }
                rows={4}
                className={`mb-3 w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none ${
                  theme === 'dark'
                    ? 'border-white/10 bg-black/30 text-white placeholder:text-zinc-500'
                    : 'border-zinc-200 bg-zinc-50 text-zinc-900 placeholder:text-zinc-400'
                }`}
                placeholder="Chỉnh sửa câu nhận diện trước khi dịch"
              />

              {activeOverlayId && (
                <div className="mb-3">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-zinc-400">
                    Bản dịch
                  </div>
                  <textarea
                    value={editorTranslation}
                    onChange={(e) =>
                      onEditorTranslationChange(
                        e.target.value
                      )
                    }
                    rows={4}
                    className={`w-full resize-none rounded-xl border px-3 py-2 text-sm outline-none ${
                      theme === 'dark'
                        ? 'border-white/10 bg-black/30 text-white placeholder:text-zinc-500'
                        : 'border-zinc-200 bg-zinc-50 text-zinc-900 placeholder:text-zinc-400'
                    }`}
                    placeholder="Chỉnh sửa bản dịch"
                  />
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onMouseDown={stopPointerEvent}
                  onPointerDown={stopPointerEvent}
                  onClick={onApplyOverlaySentence}
                  disabled={isUpdatingOverlay}
                  className={`flex-1 rounded-xl px-3 py-2 text-sm font-semibold ${
                    theme === 'dark'
                      ? 'bg-white text-black disabled:bg-zinc-700 disabled:text-zinc-300'
                      : 'bg-zinc-900 text-white disabled:bg-zinc-300'
                  }`}
                >
                  {isUpdatingOverlay
                    ? 'Đang dịch...'
                    : activeOverlayId
                    ? 'Dịch'
                    : 'Dịch'}
                </button>

                {activeOverlayId && (
                  <button
                    type="button"
                    onMouseDown={stopPointerEvent}
                    onPointerDown={stopPointerEvent}
                    onClick={onSaveEditedTranslation}
                    className={`flex-1 rounded-xl border px-3 py-2 text-sm font-semibold ${
                      theme === 'dark'
                        ? 'border-white/15 bg-white/5 text-white'
                        : 'border-zinc-300 bg-white text-zinc-900'
                    }`}
                  >
                    Save
                  </button>
                )}
                {activeOverlayId && (
                  <button
                    type="button"
                    onMouseDown={stopPointerEvent}
                    onPointerDown={stopPointerEvent}
                    onClick={() => onDeleteOverlay(activeOverlayId)}
                    className="flex-1 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-700"
                  >
                    Xóa
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
