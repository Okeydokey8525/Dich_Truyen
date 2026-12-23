import type { BubbleShape, TranslationOverlay } from '@/components/types'
import { COMIC_FONT_FAMILY, COMIC_FONT_WEIGHT } from '@/lib/readerFonts'
import { sourceStrokeEm } from '@/components/sourceTextStyle'

export type Size = { width: number; height: number }

// Mặc định (cả chế độ từng trang): Patrick Hand nhúng vào web (đợt 5G).
export const OVERLAY_FONT_FAMILY = COMIC_FONT_FAMILY

let measuringContext: CanvasRenderingContext2D | null | undefined

// Đợt 5H-2: chữ đã ngắt dòng sẵn theo hình bong bóng, gắn với đúng object style trả về.
// Nơi vẽ dùng `overlayLines.get(style) ?? overlay.translatedText` (style có whiteSpace: 'pre').
export const overlayLines = new WeakMap<object, string>()

// Đợt 8E: phần chiều cao trong bong bóng mà khối chữ dịch được chiếm tối đa.
const BUBBLE_FILL = 0.88

const getMeasuringContext = () => {
  if (measuringContext === undefined) {
    measuringContext = typeof document === 'undefined'
      ? null
      : document.createElement('canvas').getContext('2d')
  }
  return measuringContext
}

// Vị trí miếng vá xóa chữ gốc trên ảnh đang hiển thị (tọa độ gốc → tọa độ màn hình).
export const computePatchStyle = (
  overlay: TranslationOverlay,
  imageSize: Size,
  displaySize: Size,
) => {
  const patch = overlay.patch
  if (!patch || !imageSize.width || !imageSize.height || !displaySize.width || !displaySize.height) return null
  const scaleX = displaySize.width / imageSize.width
  const scaleY = displaySize.height / imageSize.height
  return {
    left: patch.x * scaleX,
    top: patch.y * scaleY,
    width: patch.width * scaleX,
    height: patch.height * scaleY,
  }
}

// Tính vị trí + cỡ chữ của một ô dịch trên ảnh đang hiển thị.
// imageSize: kích thước gốc của ảnh (toạ độ overlay tính theo ảnh gốc).
// displaySize: kích thước ảnh đang hiện trên màn hình.
// Dùng chung cho chế độ từng trang (canvas) và chế độ cuộn dọc (mỗi trang một ảnh).
type OverlayStyleOptions = { fontFamily?: string; fontScale?: number; fontWeight?: number; fitBubble?: boolean }
const styleFontSize = (style: { fontSize?: string } | null) => (style?.fontSize ? Number.parseFloat(style.fontSize) : NaN)

/**
 * Đợt 12B: kiểu chữ cho cả trang. Các ô cùng `splitGroup` (một câu tách sang nhiều khung) lấy chung
 * cỡ chữ nhỏ nhất trong nhóm, để hai nửa câu không lệch cỡ (ví dụ 18 px và 23 px).
 */
export function computeOverlayStyles(overlays: TranslationOverlay[], imageSize: Size, displaySize: Size, options?: OverlayStyleOptions) {
  const styles = overlays.map((overlay) => computeOverlayStyle(overlay, imageSize, displaySize, options))
  const groupMin = new Map<string, number>()
  overlays.forEach((overlay, index) => {
    const size = styleFontSize(styles[index])
    if (!overlay.splitGroup || !Number.isFinite(size)) return
    groupMin.set(overlay.splitGroup, Math.min(groupMin.get(overlay.splitGroup) ?? Infinity, size))
  })
  return overlays.map((overlay, index) => {
    const target = overlay.splitGroup ? groupMin.get(overlay.splitGroup) : undefined
    if (target === undefined || !(styleFontSize(styles[index]) > target + 0.25)) return styles[index]
    // Không xếp được ở cỡ chung thì giữ kiểu riêng (không làm mất ô dịch).
    return computeOverlayStyle(overlay, imageSize, displaySize, { ...options, maxFontSize: target }) ?? styles[index]
  })
}

export const computeOverlayStyle = (
  overlay: TranslationOverlay,
  imageSize: Size,
  displaySize: Size,
  // Tùy chọn đọc (đợt 5D): phông và hệ số cỡ chữ. Bỏ trống = như cũ (chế độ từng trang dùng mặc định).
  // fitBubble (đợt 5H, chế độ cuộn dọc): có bubbleBox thì xếp chữ trong bong bóng.
  options?: { fontFamily?: string; fontScale?: number; fontWeight?: number; fitBubble?: boolean; maxFontSize?: number },
) => {
  if (!imageSize.width || !imageSize.height || !displaySize.width || !displaySize.height) {
    return null
  }

  const scaleX = displaySize.width / imageSize.width
  const scaleY = displaySize.height / imageSize.height

  let scaledWidth = overlay.width * scaleX
  let scaledHeight = overlay.height * scaleY
  const exactTextRegion = Boolean(overlay.textBox)
  // Giữ khung đúng theo bbox OCR. Chỉ chừa tối đa 2px để tránh chữ chạm viền;
  // không được nới khung theo độ dài bản dịch vì sẽ che nội dung lân cận.
  const horizontalPadding = 2
  const verticalPadding = 2

  const fontFamily = options?.fontFamily || OVERLAY_FONT_FAMILY
  const fontWeight = options?.fontWeight ?? (fontFamily === COMIC_FONT_FAMILY ? COMIC_FONT_WEIGHT : 600)
  const fontScale = options?.fontScale ?? 1
  // Đợt 8D: chữ gốc đậm thì tô thêm viền cùng màu chữ cho nét dày lên (Patrick Hand chỉ có độ đậm 400).
  const strokeEm = sourceStrokeEm(overlay.sourceStyle?.stroke)
  const strokeStyle = strokeEm > 0.005 ? { WebkitTextStroke: `${strokeEm}em currentColor` } : {}
  // Nội dung có padding riêng khi hiển thị. Trừ phần đó ra trước
  // khi đo, nếu không phép đo sẽ luôn rộng/cao hơn vùng thật.
  const contentPaddingX = exactTextRegion ? 8 : 32
  const contentPaddingY = exactTextRegion ? 4 : 16
  let availableWidth = Math.max(4, scaledWidth + horizontalPadding * 2 - contentPaddingX)
  let availableHeight = Math.max(4, scaledHeight + verticalPadding * 2 - contentPaddingY)
  const measureText = (fontSize: number) => {
    const context = getMeasuringContext()
    if (!context) {
      return { lineCount: 1, height: fontSize * 1.15 }
    }
    context.font = `${fontWeight} ${fontSize}px ${fontFamily}`
    const lines: string[] = []
    for (const paragraph of overlay.translatedText.split(/\n+/)) {
      const words = paragraph.trim().split(/\s+/).filter(Boolean)
      let line = ''
      if (words.length === 0) {
        lines.push('')
        continue
      }
      for (const word of words) {
        if (context.measureText(word).width > availableWidth) {
          if (line) {
            lines.push(line)
            line = ''
          }
          let chunk = ''
          for (const character of word) {
            const candidate = `${chunk}${character}`
            if (chunk && context.measureText(candidate).width > availableWidth) {
              lines.push(chunk)
              chunk = character
            } else {
              chunk = candidate
            }
          }
          line = chunk
          continue
        }
        const candidate = line ? `${line} ${word}` : word
        if (line && context.measureText(candidate).width > availableWidth) {
          lines.push(line)
          line = word
        } else {
          line = candidate
        }
      }
      if (line) lines.push(line)
    }
    const lineCount = Math.max(1, lines.length)
    return { lineCount, height: lineCount * fontSize * 1.15 }
  }

  const sourceLineCount = Math.max(1, overlay.textBoxes?.length ?? 1)
  const sourceLineHeight = Math.max(10, scaledHeight / sourceLineCount)
  // Vẫn thu nhỏ dần cho vừa khung bên dưới, nên chữ lớn chỉ lớn khi khung còn chỗ.
  // Đợt 8D: biết cỡ chữ gốc (dòng Lens) thì theo đúng cỡ đó, kể cả chữ to (tiếng hét, lời dẫn lớn),
  // tối đa 8 % bề rộng trang; không biết thì như cũ (≤ 22 px). Khung dòng Lens chỉ cao cỡ thân chữ in hoa,
  // chữ hoa của Patrick Hand cao ~0,7 cỡ phông → nhân 1,2 để chữ dịch nhìn cao bằng chữ gốc.
  const sourceFontSize = overlay.sourceStyle ? overlay.sourceStyle.fontSize * scaleY * 1.2 : 0
  const preferredFontSize = sourceFontSize > 0
    ? Math.min(displaySize.width * 0.08, Math.max(12, sourceFontSize)) * fontScale
    : Math.min(22 * fontScale, Math.max(12, sourceLineHeight * 0.92) * fontScale)
  // Đợt 5G: cỡ chữ tối thiểu theo bề rộng trang đang hiển thị (~1,6 %, trong khoảng 10–13 px,
  // nhân hệ số cỡ chữ người đọc chọn); trước đây có thể thu tới 4 px trên điện thoại.
  const minimumFontSize = Math.min(preferredFontSize, Math.min(13, Math.max(10, displaySize.width * 0.016)) * fontScale)

  if (options?.fitBubble && (overlay.bubbleBox || overlay.transparentBackground)) {
    const source = overlay.textBox ?? overlay
    const bubble = overlay.bubbleBox
    const fontCap = Math.min(options?.maxFontSize ?? Infinity, bubble
      ? sourceFontSize > 0
        ? Math.min(displaySize.width * 0.08 * fontScale, Math.max(preferredFontSize * 1.5, minimumFontSize * 1.3))
        : Math.min(22 * fontScale, Math.max(preferredFontSize, minimumFontSize * 1.3))
      : preferredFontSize)
    const anchor = {
      left: source.x * scaleX,
      right: (source.x + source.width) * scaleX,
      top: source.y * scaleY,
      bottom: (source.y + source.height) * scaleY,
      center: Boolean(bubble?.shape?.open),
      reach: 0.35,
    }
    // Đợt 10E: cỡ sàn như 8E (~9 px × hệ số); nhỏ hơn thì không đọc được, giữ chữ gốc thay vì vẽ chữ li ti.
    const fontFloor = Math.min(fontCap, Math.max(9 * fontScale, minimumFontSize * 0.9))
    const fit = (shape: BubbleShape, reach = anchor.reach) =>
      layoutInShape(shape, overlay.translatedText, scaleX, scaleY, fontFamily, fontWeight, fontCap, fontFloor, { ...anchor, reach })
    const rectShape = (safeBox: { x: number; y: number; width: number; height: number }): BubbleShape => {
      const gap = Math.min(safeBox.width, safeBox.height) * 0.07
      return {
        top: Math.max(0, safeBox.y + gap),
        rowHeight: Math.max(0, Math.min(imageSize.height, safeBox.y + safeBox.height - gap) - Math.max(0, safeBox.y + gap)),
        left: [Math.max(0, safeBox.x + gap)],
        right: [Math.min(imageSize.width, safeBox.x + safeBox.width - gap)],
      }
    }
    // Hình bong bóng hoặc hình chữ nhật lớn nhất trong bong bóng (đều nằm trong vùng đã đo): chọn cách cho
    // chữ to hơn, như 8E. Không có bong bóng thì chỉ xếp trong khung chữ gốc.
    const shaped = bubble?.shape ? fit(bubble.shape) : null
    // Hình chữ nhật đã nằm trọn trong vùng đo được nên khó lấn sang bong bóng khác: cho khối chữ nới quá
    // khung chữ gốc tới 80 % chiều cao mỗi phía (hình bong bóng tô loang chỉ 35 %).
    const boxed = bubble ? fit(rectShape(bubble), 0.8) : null
    const best = shaped && boxed ? (boxed.fontSize > shaped.fontSize ? boxed : shaped) : shaped ?? boxed
    const bounded = best ?? fit(rectShape(source))
    if (!bounded) return null
    const style = {
      left: bounded.left,
      top: bounded.top,
      width: bounded.width,
      height: bounded.height,
      display: 'grid',
      justifyItems: 'center',
      alignItems: 'start',
      padding: 0,
      paddingTop: bounded.halo,
      whiteSpace: 'pre' as const,
      fontSize: `${bounded.fontSize}px`,
      fontFamily,
      fontWeight,
      lineHeight: 1.15,
      letterSpacing: '0.01em',
      ...strokeStyle,
    }
    overlayLines.set(style, bounded.lines.join('\n'))
    return style
  }

  let fontSize = Math.min(preferredFontSize, Math.max(minimumFontSize, options?.maxFontSize ?? Infinity))
  let measured = measureText(fontSize)
  while (fontSize > minimumFontSize && measured.height > availableHeight) {
    fontSize = Math.max(minimumFontSize, fontSize - 1)
    measured = measureText(fontSize)
  }
  // Nếu chiều cao vừa nhưng một dòng vẫn rộng do font fallback khác với
  // canvas, tiếp tục giảm cho tới khi cả hai điều kiện đều đạt.
  while (fontSize > minimumFontSize && measured.lineCount > 0 && measured.height > availableHeight) {
    fontSize = Math.max(minimumFontSize, fontSize - 0.5)
    measured = measureText(fontSize)
  }
  // Ở cỡ tối thiểu mà vẫn chưa vừa: nới khung quanh tâm ô, rộng thêm tối đa 30 %; còn thiếu thì cao thêm
  // đúng bằng phần chữ cần (không cắt chữ). Màu nền ô dịch che phần tranh bị nới vào.
  let centerX = (overlay.x + overlay.width / 2) * scaleX
  let centerY = (overlay.y + overlay.height / 2) * scaleY
  if (measured.height > availableHeight) {
    const extraWidth = Math.min(scaledWidth * 0.3, Math.max(0, displaySize.width - scaledWidth))
    scaledWidth += extraWidth
    availableWidth += extraWidth
    measured = measureText(fontSize)
    if (measured.height > availableHeight) {
      const extraHeight = measured.height - availableHeight
      scaledHeight += extraHeight
      availableHeight += extraHeight
    }
  }
  const renderedWidth = Math.min(displaySize.width, scaledWidth + horizontalPadding * 2)
  const renderedHeight = scaledHeight + verticalPadding * 2
  // Giữ khung trong ảnh khi nới gần mép.
  centerX = Math.min(Math.max(centerX, renderedWidth / 2), displaySize.width - renderedWidth / 2)
  centerY = Math.min(Math.max(centerY, renderedHeight / 2), Math.max(renderedHeight / 2, displaySize.height - renderedHeight / 2))

  return {
    left: Math.max(0, centerX - renderedWidth / 2),
    top: Math.max(0, centerY - renderedHeight / 2),
    width: renderedWidth,
    height: renderedHeight,
    fontSize: `${fontSize}px`,
    fontFamily,
    fontWeight,
    lineHeight: 1.15,
    letterSpacing: '0.01em',
    ...strokeStyle,
  }
}

// Mỗi dòng được đo tại đúng độ cao của nó, gồm cả dấu tiếng Việt, nét viền và khoảng cách tới mép.
const layoutInShape = (
  shape: BubbleShape,
  text: string,
  scaleX: number,
  scaleY: number,
  fontFamily: string,
  fontWeight: number,
  maxFont: number,
  minFont: number,
  anchor: { left: number; right: number; top: number; bottom: number; center: boolean; reach: number },
) => {
  const context = getMeasuringContext()
  const words = text.split(/\s+/).filter(Boolean)
  const rowCount = shape.left.length
  const rowHeight = shape.rowHeight * scaleY
  if (!context || !words.length || !rowCount || rowHeight <= 0) return null
  const rowTop = shape.top * scaleY
  const shapeBottom = rowTop + rowCount * rowHeight
  const mids = shape.left.map((l, i) => ((l + shape.right[i]) / 2) * scaleX).sort((a, b) => a - b)
  const anchorX = (anchor.left + anchor.right) / 2
  const horizontalReach = (anchor.right - anchor.left) * 0.18
  const centerX = Math.min(anchorX + horizontalReach, Math.max(anchorX - horizontalReach, mids[rowCount >> 1]))
  const shapeCenterY = (rowTop + shapeBottom) / 2
  const widthBetween = (y0: number, y1: number) => {
    const start = Math.floor((y0 - rowTop) / rowHeight)
    const end = Math.ceil((y1 - rowTop) / rowHeight) - 1
    if (start < 0 || end >= rowCount || end < start) return 0
    let width = Infinity
    for (let row = start; row <= end; row += 1) {
      width = Math.min(width, 2 * Math.min(centerX - shape.left[row] * scaleX, shape.right[row] * scaleX - centerX))
    }
    return Math.max(0, width)
  }
  const margin = (shapeBottom - rowTop) * (1 - BUBBLE_FILL) / 2
  const anchorY = anchor.center ? (anchor.top + anchor.bottom) / 2 : shapeCenterY
  const reach = (anchor.bottom - anchor.top) * anchor.reach
  const usableTop = Math.max(rowTop + margin, anchor.top - reach)
  const usableBottom = Math.min(shapeBottom - margin, anchor.bottom + reach)
  context.textAlign = 'center'
  for (let fontSize = Math.max(1, maxFont); fontSize >= Math.max(1, minFont) - 0.001; fontSize -= 0.5) {
    context.font = `${fontWeight} ${fontSize}px ${fontFamily}`
    const lineHeight = fontSize * 1.15
    const halo = Math.max(2, fontSize * 0.09)
    const measured = new Map<string, TextMetrics>()
    const measure = (line: string) => {
      const cached = measured.get(line)
      if (cached) return cached
      const value = context.measureText(line)
      measured.set(line, value)
      return value
    }
    const widthOf = (line: string) => measure(line).width + line.length * fontSize * 0.01
    const maxLines = Math.min(Math.floor((usableBottom - usableTop) / lineHeight), words.length)
    for (let lineCount = 1; lineCount <= maxLines; lineCount += 1) {
      const half = lineCount * lineHeight / 2
      const centerY = Math.min(usableBottom - half, Math.max(usableTop + half, anchorY))
      const blockTop = centerY - half
      const lines: string[] = []
      let index = 0
      let blockWidth = 0
      for (let i = 0; i < lineCount; i += 1) {
        const y = blockTop + i * lineHeight
        const limit = widthBetween(y - halo, y + lineHeight + halo) - halo * 2
        let line = words[index++]
        if (widthOf(line) > limit) break
        const lastWord = words.length - (lineCount - i - 1)
        while (index < lastWord && widthOf(`${line} ${words[index]}`) <= limit) line += ` ${words[index++]}`
        const metrics = measure(line)
        const glyphWidth = 2 * Math.max(metrics.actualBoundingBoxLeft, metrics.actualBoundingBoxRight)
        const ascent = metrics.fontBoundingBoxAscent ?? fontSize * 0.8
        const descent = metrics.fontBoundingBoxDescent ?? fontSize * 0.2
        const baseline = y + (lineHeight + ascent - descent) / 2
        const inkLimit = widthBetween(baseline - metrics.actualBoundingBoxAscent - halo, baseline + metrics.actualBoundingBoxDescent + halo) - halo * 2
        if (Math.max(widthOf(line), glyphWidth + line.length * fontSize * 0.01) > inkLimit) break
        blockWidth = Math.max(blockWidth, widthOf(line) + halo * 2)
        lines.push(line)
      }
      if (lines.length !== lineCount || index < words.length) continue
      return {
        fontSize,
        lines,
        halo,
        left: centerX - blockWidth / 2,
        top: blockTop - halo,
        width: blockWidth,
        height: lineCount * lineHeight + halo * 2 + 1,
      }
    }
  }
  return null
}
