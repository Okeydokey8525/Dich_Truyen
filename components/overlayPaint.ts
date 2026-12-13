import type { CSSProperties } from 'react'
import type { SelectionRect, TranslationOverlay } from '@/components/types'

export type OverlayColors = { fillColor: string; textColor: string }

const SAMPLE_SIZE = 48

/**
 * Lấy màu nền quanh vùng chữ: đọc một dải viền mỏng ngay quanh khung chữ (nơi gần như
 * chỉ có nền, không có nét chữ) rồi lấy trung vị từng kênh màu để bỏ qua nét viền bóng
 * thoại hay vài điểm nhiễu. Chữ dịch chọn đen hoặc trắng theo độ sáng của nền.
 */
export function sampleOverlayColors(
  source: CanvasImageSource,
  box: SelectionRect,
  imageWidth: number,
  imageHeight: number,
): OverlayColors | null {
  if (!imageWidth || !imageHeight || box.width <= 0 || box.height <= 0) return null
  const pad = Math.max(3, Math.round(Math.min(box.width, box.height) * 0.06))
  const left = Math.max(0, box.x - pad)
  const top = Math.max(0, box.y - pad)
  const right = Math.min(imageWidth, box.x + box.width + pad)
  const bottom = Math.min(imageHeight, box.y + box.height + pad)
  const regionWidth = right - left
  const regionHeight = bottom - top
  if (regionWidth <= 0 || regionHeight <= 0) return null

  const scale = Math.min(1, SAMPLE_SIZE / Math.max(regionWidth, regionHeight))
  const canvasWidth = Math.max(4, Math.round(regionWidth * scale))
  const canvasHeight = Math.max(4, Math.round(regionHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = canvasWidth
  canvas.height = canvasHeight
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  try {
    context.drawImage(source, left, top, regionWidth, regionHeight, 0, 0, canvasWidth, canvasHeight)
  } catch {
    return null
  }
  let pixels: Uint8ClampedArray
  try {
    pixels = context.getImageData(0, 0, canvasWidth, canvasHeight).data
  } catch {
    return null // ảnh khác nguồn không cho đọc điểm ảnh
  }

  // Khung chữ trong hệ tọa độ canvas nhỏ, thu vào 1 px: điểm nằm ngoài khung này là viền.
  const innerLeft = (box.x - left) * scale + 1
  const innerTop = (box.y - top) * scale + 1
  const innerRight = (box.x + box.width - left) * scale - 1
  const innerBottom = (box.y + box.height - top) * scale - 1
  const reds: number[] = []
  const greens: number[] = []
  const blues: number[] = []
  for (let y = 0; y < canvasHeight; y += 1) {
    for (let x = 0; x < canvasWidth; x += 1) {
      const inside = x > innerLeft && x < innerRight && y > innerTop && y < innerBottom
      if (inside) continue
      const offset = (y * canvasWidth + x) * 4
      reds.push(pixels[offset])
      greens.push(pixels[offset + 1])
      blues.push(pixels[offset + 2])
    }
  }
  if (reds.length === 0) return null
  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]
  const red = median(reds)
  const green = median(greens)
  const blue = median(blues)
  const luminance = 0.299 * red + 0.587 * green + 0.114 * blue
  return {
    fillColor: `rgb(${red}, ${green}, ${blue})`,
    textColor: luminance >= 140 ? '#111111' : '#ffffff',
  }
}

/** Màu nền, màu chữ, viền mờ cho ô dịch (dùng chung cho chế độ cuộn dọc và từng trang). */
export function computeOverlayPaint(overlay: TranslationOverlay): CSSProperties {
  const fillColor = overlay.fillColor ?? '#ffffff'
  const textColor = overlay.textColor ?? '#111111'
  // Viền mờ cùng màu nền để mép ô hòa vào hình thay vì một khung cắt cứng;
  // bóng chữ ngược màu giúp đọc được cả khi nền không đều.
  const haloColor = textColor === '#ffffff' ? 'rgba(0, 0, 0, 0.55)' : 'rgba(255, 255, 255, 0.6)'
  if (overlay.patch?.mode === 'complex' || (overlay.transparentBackground && !overlay.patch)) {
    // Đợt 5I-2: chữ nằm thẳng trên hình vẽ (lời dẫn trên tranh màu, chữ ngoài bong bóng). Bóng mờ nhẹ
    // không đủ tương phản trên nền nhiều màu, nên dùng viền đậm ngược màu như chữ của nhóm dịch:
    // nền tối/vừa → chữ trắng viền đen, nền rất sáng → chữ đen viền trắng.
    const light = overlay.patch?.luma === undefined ? textColor !== '#ffffff' : overlay.patch.luma >= 170
    const ink = light ? '#111111' : '#ffffff'
    const edge = light ? 'rgba(255, 255, 255, 0.95)' : 'rgba(0, 0, 0, 0.9)'
    const offsets = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]
    return {
      backgroundColor: 'transparent',
      color: ink,
      textShadow: [...offsets.map(([x, y]) => `${x}px ${y}px 0 ${edge}`), `0 0 3px ${edge}`].join(', '),
    }
  }
  if (overlay.patch) {
    // Chữ gốc đã được xóa bằng miếng vá bên dưới: ô dịch trong suốt, chỉ còn chữ + bóng chữ.
    return {
      backgroundColor: 'transparent',
      color: textColor,
      textShadow: `0 0 3px ${haloColor}, 0 0 2px ${haloColor}, 0 0 1px ${haloColor}`,
    }
  }
  return {
    backgroundColor: fillColor,
    color: textColor,
    borderRadius: 6,
    boxShadow: `0 0 6px 3px ${fillColor}`,
    textShadow: `0 0 2px ${haloColor}, 0 0 1px ${haloColor}`,
  }
}
