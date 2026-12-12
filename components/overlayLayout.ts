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
export const computeOverlayStyle = (
  overlay: TranslationOverlay,
  imageSize: Size,
  displaySize: Size,
  // Tùy chọn đọc (đợt 5D): phông và hệ số cỡ chữ. Bỏ trống = như cũ (chế độ từng trang dùng mặc định).
  // fitBubble (đợt 5H, chế độ cuộn dọc): có bubbleBox thì xếp chữ trong bong bóng.
  options?: { fontFamily?: string; fontScale?: number; fontWeight?: number; fitBubble?: boolean },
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
  let fontSize = preferredFontSize
  let measured = measureText(fontSize)
  // Đợt 5G: cỡ chữ tối thiểu theo bề rộng trang đang hiển thị (~1,6 %, trong khoảng 10–13 px,
  // nhân hệ số cỡ chữ người đọc chọn); trước đây có thể thu tới 4 px trên điện thoại.
  const minimumFontSize = Math.min(preferredFontSize, Math.min(13, Math.max(10, displaySize.width * 0.016)) * fontScale)

  // Đợt 5H: biết vùng trong bong bóng thì xếp chữ ở đó: chọn cỡ lớn nhất vừa khi xuống hàng theo
  // bề rộng bong bóng; sàn thấp hơn một chút (9 px trên điện thoại) để ít phải tràn ra ngoài.
  if (options?.fitBubble && overlay.bubbleBox) {
    const bubble = overlay.bubbleBox
    const bubbleLeft = bubble.x * scaleX
    const bubbleTop = bubble.y * scaleY
    const bubbleWidth = bubble.width * scaleX
    let bubbleHeight = bubble.height * scaleY
    const inset = Math.max(2, Math.min(bubbleWidth, bubbleHeight) * 0.05)
    // Trừ hao ~4 % vì trang hiển thị có giãn chữ 0,01em mà canvas đo không tính.
    availableWidth = Math.max(4, (bubbleWidth - inset * 2) * 0.96)
    availableHeight = Math.max(4, bubbleHeight - inset * 2)
    // Đợt 8E: khối chữ chiếm tối đa ~88 % chiều cao trong bong bóng (dư một chút, không sát viền).
    const fillHeight = availableHeight * BUBBLE_FILL
    const bubbleFloor = Math.min(preferredFontSize, Math.max(9 * fontScale, minimumFontSize * 0.9))
    // Trong bong bóng còn chỗ thì cho chữ to hơn cỡ dòng chữ gốc, tới 1,3 lần cỡ sàn (≤ 22 px × hệ số).
    // Đợt 8E (sửa 8D): có cỡ chữ gốc thì được phóng to tới 1,5 lần cỡ đó (tối đa 8 % bề rộng trang) để
    // lấp chỗ trống trong bong bóng; cỡ thật là cỡ lớn nhất còn vừa, nên câu ngắn không phình quá 1,5 lần.
    const bubbleCap = sourceFontSize > 0
      ? Math.min(displaySize.width * 0.08 * fontScale, Math.max(preferredFontSize * 1.5, minimumFontSize * 1.3))
      : Math.min(22 * fontScale, Math.max(preferredFontSize, minimumFontSize * 1.3))
    let bubbleFont = bubbleCap
    let bubbleMeasured = measureText(bubbleFont)
    while (bubbleFont > bubbleFloor && bubbleMeasured.height > fillHeight) {
      bubbleFont = Math.max(bubbleFloor, bubbleFont - 0.5)
      bubbleMeasured = measureText(bubbleFont)
    }
    // Đợt 5H-2: xếp từng dòng theo bề rộng thật của bong bóng ở dòng đó (dòng giữa dài, trên/dưới ngắn).
    // Dùng khi cho chữ to bằng hoặc hơn cách hình chữ nhật, hoặc khi cách đó phải nới khung.
    const shaped = overlay.bubbleBox.shape
      ? layoutInShape(overlay.bubbleBox.shape, overlay.translatedText, scaleX, scaleY, fontFamily, fontWeight, bubbleCap, bubbleFloor,
        {
          top: (overlay.textBox ?? overlay).y * scaleY,
          bottom: ((overlay.textBox ?? overlay).y + (overlay.textBox ?? overlay).height) * scaleY,
          center: Boolean(overlay.bubbleBox.shape.open),
        })
      : null
    if (shaped && (shaped.fontSize >= bubbleFont || bubbleMeasured.height > availableHeight)) {
      const style = {
        left: Math.max(0, Math.min(displaySize.width - shaped.width, shaped.left)),
        top: Math.max(0, shaped.top),
        width: shaped.width,
        height: shaped.height,
        padding: 0,
        whiteSpace: 'pre' as const,
        fontSize: `${shaped.fontSize}px`,
        fontFamily,
        fontWeight,
        lineHeight: 1.15,
        letterSpacing: '0.01em',
        ...strokeStyle,
      }
      overlayLines.set(style, shaped.lines.join('\n'))
      return style
    }
    let bubbleY = bubbleTop
    if (bubbleMeasured.height > availableHeight) {
      // Bong bóng quá nhỏ: cao thêm quanh tâm đúng phần chữ cần, không cắt chữ.
      const extra = bubbleMeasured.height - availableHeight
      bubbleHeight += extra
      bubbleY = Math.max(0, bubbleTop - extra / 2)
    }
    return {
      left: bubbleLeft,
      top: bubbleY,
      width: bubbleWidth,
      height: bubbleHeight,
      padding: `${inset}px`,
      fontSize: `${bubbleFont}px`,
      fontFamily,
      fontWeight,
      lineHeight: 1.15,
      letterSpacing: '0.01em',
      ...strokeStyle,
    }
  }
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

// Đợt 5H-2: thử từ cỡ lớn xuống cỡ sàn; với mỗi cỡ, thử 1, 2, 3… dòng xếp quanh tâm bong bóng,
// mỗi dòng rộng tối đa bằng đoạn bong bóng ở độ cao của dòng đó (đối xứng quanh cột tâm).
// Không cắt đôi từ; không vừa ở cỡ sàn thì trả null để dùng cách hình chữ nhật.
const layoutInShape = (
  shape: BubbleShape,
  text: string,
  scaleX: number,
  scaleY: number,
  fontFamily: string,
  fontWeight: number,
  maxFont: number,
  minFont: number,
  // Khung chữ gốc theo chiều dọc. `center` (hình cụt ở mép ảnh): khối chữ đặt quanh tâm khung này thay vì
  // tâm hình. Đợt 8E: hình tô loang có thể lấn sang bong bóng vẽ chồng bên cạnh, nên khối chữ chỉ được
  // nới quá khung chữ gốc 35 % chiều cao mỗi phía.
  anchor?: { top: number; bottom: number; center: boolean },
) => {
  const context = getMeasuringContext()
  const words = text.split(/\s+/).filter(Boolean)
  const rowCount = shape.left.length
  if (!context || words.length === 0 || rowCount < 3) return null
  context.font = `${fontWeight} 100px ${fontFamily}`
  // Bề rộng ở cỡ 100 px rồi nhân tỉ lệ; ×1,03 trừ hao giãn chữ 0,01em và làm tròn điểm ảnh.
  const wordWidth = words.map((word) => context.measureText(word).width * 1.03)
  const spaceWidth = context.measureText(' ').width * 1.03
  const rowTop = shape.top * scaleY
  const rowHeight = shape.rowHeight * scaleY
  const shapeBottom = rowTop + rowCount * rowHeight
  const mids = shape.left.map((l, i) => ((l + shape.right[i]) / 2) * scaleX).sort((a, b) => a - b)
  const centerX = mids[rowCount >> 1]
  const shapeCenterY = (rowTop + shapeBottom) / 2
  const widthBetween = (y0: number, y1: number) => {
    const i0 = Math.floor((y0 - rowTop) / rowHeight)
    const i1 = Math.ceil((y1 - rowTop) / rowHeight) - 1
    if (i0 < 0 || i1 >= rowCount || i1 < i0) return 0
    let width = Infinity
    for (let i = i0; i <= i1; i += 1) {
      width = Math.min(width, 2 * Math.min(centerX - shape.left[i] * scaleX, shape.right[i] * scaleX - centerX))
    }
    return Math.max(0, width)
  }
  // Đợt 8E: chừa ~6 % chiều cao hình ở trên và dưới để chữ không sát viền bong bóng.
  const margin = (shapeBottom - rowTop) * (1 - BUBBLE_FILL) / 2
  const anchorY = anchor?.center ? (anchor.top + anchor.bottom) / 2 : undefined
  const reach = anchor ? (anchor.bottom - anchor.top) * 0.35 : 0
  const usableTop = anchor ? Math.max(rowTop + margin, anchor.top - reach) : rowTop + margin
  const usableBottom = anchor ? Math.min(shapeBottom - margin, anchor.bottom + reach) : shapeBottom - margin
  for (let fontSize = maxFont; fontSize >= minFont - 0.001; fontSize -= 0.5) {
    const lineHeight = fontSize * 1.15
    const scale = fontSize / 100
    const sidePad = fontSize * 0.3
    const maxLines = Math.floor((usableBottom - usableTop) / lineHeight)
    for (let lineCount = 1; lineCount <= Math.min(maxLines, words.length); lineCount += 1) {
      const half = (lineCount * lineHeight) / 2
      const centerY = Math.min(usableBottom - half, Math.max(usableTop + half, anchorY ?? shapeCenterY))
      const blockTop = centerY - half
      const limits: number[] = []
      for (let i = 0; i < lineCount; i += 1) {
        const y0 = blockTop + i * lineHeight - fontSize * 0.1
        limits.push(widthBetween(y0, y0 + lineHeight + fontSize * 0.2) - sidePad * 2)
      }
      const lines: string[] = []
      const lineWidths: number[] = []
      let index = 0
      let ok = true
      for (let i = 0; i < lineCount && index < words.length; i += 1) {
        let width = wordWidth[index] * scale
        if (width > limits[i]) { ok = false; break }
        let line = words[index]
        index += 1
        while (index < words.length && width + (spaceWidth + wordWidth[index]) * scale <= limits[i]) {
          width += (spaceWidth + wordWidth[index]) * scale
          line += ' ' + words[index]
          index += 1
        }
        lines.push(line)
        lineWidths.push(width)
      }
      if (!ok || index < words.length) continue
      const blockHeight = lines.length * lineHeight
      const blockWidth = Math.max(...lineWidths) + sidePad
      return {
        fontSize,
        lines,
        left: centerX - blockWidth / 2,
        top: centerY - blockHeight / 2,
        width: blockWidth,
        height: blockHeight + 2,
      }
    }
  }
  return null
}
