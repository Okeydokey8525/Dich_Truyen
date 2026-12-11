import type { TranslationOverlay } from '@/components/types'
import { COMIC_FONT_FAMILY, COMIC_FONT_WEIGHT } from '@/lib/readerFonts'

export type Size = { width: number; height: number }

// Mặc định (cả chế độ từng trang): Patrick Hand nhúng vào web (đợt 5G).
export const OVERLAY_FONT_FAMILY = COMIC_FONT_FAMILY

let measuringContext: CanvasRenderingContext2D | null | undefined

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
  options?: { fontFamily?: string; fontScale?: number; fontWeight?: number },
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
  // Nội dung có padding riêng khi hiển thị. Trừ phần đó ra trước
  // khi đo, nếu không phép đo sẽ luôn rộng/cao hơn vùng thật.
  const contentPaddingX = exactTextRegion ? 8 : 32
  const contentPaddingY = exactTextRegion ? 4 : 16
  let availableWidth = Math.max(4, scaledWidth + horizontalPadding * 2 - contentPaddingX)
  let availableHeight = Math.max(4, scaledHeight + verticalPadding * 2 - contentPaddingY)
  const measureText = (fontSize: number) => {
    const context = getMeasuringContext()
    if (!context) {
      return { lineCount: 1, height: fontSize * 1.12 }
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
    return { lineCount, height: lineCount * fontSize * 1.12 }
  }

  const sourceLineCount = Math.max(1, overlay.textBoxes?.length ?? 1)
  const sourceLineHeight = Math.max(10, scaledHeight / sourceLineCount)
  // Vẫn thu nhỏ dần cho vừa khung bên dưới, nên chữ lớn chỉ lớn khi khung còn chỗ.
  const preferredFontSize = Math.min(22 * fontScale, Math.max(12, sourceLineHeight * 0.92) * fontScale)
  let fontSize = preferredFontSize
  let measured = measureText(fontSize)
  // Đợt 5G: cỡ chữ tối thiểu theo bề rộng trang đang hiển thị (~1,6 %, trong khoảng 10–13 px,
  // nhân hệ số cỡ chữ người đọc chọn); trước đây có thể thu tới 4 px trên điện thoại.
  const minimumFontSize = Math.min(preferredFontSize, Math.min(13, Math.max(10, displaySize.width * 0.016)) * fontScale)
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
    lineHeight: 1.12,
    letterSpacing: '0.01em',
  }
}
