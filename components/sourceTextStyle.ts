import type { SelectionRect } from '@/components/types'

// Đợt 8D: đo cỡ và độ đậm của chữ gốc để chữ dịch giống bản gốc.
// - Cỡ chữ: cạnh ngắn trung vị của các khung dòng Lens (tọa độ ảnh gốc).
// - Độ đậm: độ dày nét / chiều cao dòng. Trong từng khung dòng, tách sáng/tối bằng Otsu, lấy lớp ít điểm hơn
//   làm nét chữ; độ dày nét tại một điểm = min(đoạn liền theo hàng ngang, theo cột dọc) chứa điểm đó;
//   lấy trung vị trên mọi điểm nét. Đo thật: chữ thoại thường (truyện yêu tinh) 0,15–0,19 dòng, chữ đậm
//   (truyện 4 khung) 0,17–0,28 → hai nhóm chồng nhau nên không chia ngưỡng, chữ dịch được làm dày theo
//   tỉ lệ (`sourceStrokeEm`).
// Chạy trên trình duyệt cho cả lần quét mới và trang lấy từ cache; không lưu vào cache dùng chung.

export type SourceTextStyle = { fontSize: number; stroke: number }

/**
 * Độ dày viền tô thêm cho chữ dịch (đơn vị em) theo độ dày nét chữ gốc: Patrick Hand tự nó mảnh
 * (~0,13 dòng) nên chỉ phần dày hơn mới được bù, tối đa 0,06 em. Đo lỗi (> 0,4) thì không bù.
 */
export const sourceStrokeEm = (stroke: number | undefined) =>
  !stroke || stroke > 0.4 ? 0 : Math.round(Math.min(0.06, Math.max(0, (stroke - 0.13) * 0.6)) * 1000) / 1000

const median = (values: number[]) => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

let workCanvas: HTMLCanvasElement | null = null

/** Độ dày nét / chiều cao dòng của một khung dòng; null nếu không đo được. */
const lineStrokeRatio = (source: CanvasImageSource, box: SelectionRect, imageWidth: number, imageHeight: number): number | null => {
  const left = Math.max(0, Math.floor(box.x))
  const top = Math.max(0, Math.floor(box.y))
  const right = Math.min(imageWidth, Math.ceil(box.x + box.width))
  const bottom = Math.min(imageHeight, Math.ceil(box.y + box.height))
  const regionWidth = right - left
  const regionHeight = bottom - top
  const thickness = Math.min(regionWidth, regionHeight)
  if (thickness < 6) return null
  // Thu về khoảng 40 px theo cạnh ngắn: đủ chi tiết để đo nét, đủ nhanh.
  const scale = Math.min(1, 40 / thickness)
  const width = Math.max(4, Math.round(regionWidth * scale))
  const height = Math.max(4, Math.round(regionHeight * scale))
  if (width * height > 160_000) return null
  workCanvas ??= document.createElement('canvas')
  workCanvas.width = width
  workCanvas.height = height
  const context = workCanvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  let pixels: Uint8ClampedArray
  try {
    context.drawImage(source, left, top, regionWidth, regionHeight, 0, 0, width, height)
    pixels = context.getImageData(0, 0, width, height).data
  } catch {
    return null
  }
  const count = width * height
  const luma = new Uint8Array(count)
  const histogram = new Array<number>(256).fill(0)
  for (let index = 0; index < count; index += 1) {
    const offset = index * 4
    const value = Math.round(0.299 * pixels[offset] + 0.587 * pixels[offset + 1] + 0.114 * pixels[offset + 2])
    luma[index] = value
    histogram[value] += 1
  }
  // Otsu
  let sumAll = 0
  for (let value = 0; value < 256; value += 1) sumAll += value * histogram[value]
  let weightBack = 0
  let sumBack = 0
  let best = -1
  let threshold = 128
  for (let value = 0; value < 256; value += 1) {
    weightBack += histogram[value]
    if (weightBack === 0) continue
    const weightFore = count - weightBack
    if (weightFore === 0) break
    sumBack += value * histogram[value]
    const meanBack = sumBack / weightBack
    const meanFore = (sumAll - sumBack) / weightFore
    const between = weightBack * weightFore * (meanBack - meanFore) ** 2
    if (between > best) {
      best = between
      threshold = value
    }
  }
  let darkCount = 0
  for (let index = 0; index < count; index += 1) if (luma[index] <= threshold) darkCount += 1
  // Hai lớp quá sát nhau (ảnh mờ, nền đồng màu) thì không đo.
  let darkSum = 0
  let lightSum = 0
  for (let index = 0; index < count; index += 1) {
    if (luma[index] <= threshold) darkSum += luma[index]
    else lightSum += luma[index]
  }
  const lightCount = count - darkCount
  if (darkCount === 0 || lightCount === 0 || lightSum / lightCount - darkSum / darkCount < 60) return null
  const inkIsDark = darkCount <= lightCount
  const ink = new Uint8Array(count)
  let inkCount = 0
  for (let index = 0; index < count; index += 1) {
    if ((luma[index] <= threshold) === inkIsDark) {
      ink[index] = 1
      inkCount += 1
    }
  }
  if (inkCount < 12 || inkCount > count * 0.6) return null
  const horizontal = new Uint16Array(count)
  for (let y = 0; y < height; y += 1) {
    let x = 0
    while (x < width) {
      if (!ink[y * width + x]) {
        x += 1
        continue
      }
      let end = x
      while (end < width && ink[y * width + end]) end += 1
      for (let fill = x; fill < end; fill += 1) horizontal[y * width + fill] = end - x
      x = end
    }
  }
  const runs: number[] = []
  for (let x = 0; x < width; x += 1) {
    let y = 0
    while (y < height) {
      if (!ink[y * width + x]) {
        y += 1
        continue
      }
      let end = y
      while (end < height && ink[end * width + x]) end += 1
      for (let fill = y; fill < end; fill += 1) runs.push(Math.min(horizontal[fill * width + x], end - y))
      y = end
    }
  }
  return median(runs) / Math.min(width, height)
}

export function measureSourceText(
  source: CanvasImageSource | null | undefined,
  lineBoxes: SelectionRect[] | undefined,
  imageWidth: number,
  imageHeight: number,
): SourceTextStyle | null {
  if (!source || !lineBoxes?.length || typeof document === 'undefined') return null
  const fontSize = median(lineBoxes.map((box) => Math.min(box.width, box.height)))
  if (!(fontSize > 0)) return null
  // Đo tối đa 4 dòng (dòng dài nhất trước) cho nhanh.
  const ratios = [...lineBoxes]
    .sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height))
    .slice(0, 4)
    .map((box) => lineStrokeRatio(source, box, imageWidth, imageHeight))
    .filter((value): value is number => value !== null)
  const stroke = ratios.length ? median(ratios) : 0
  return { fontSize, stroke: Math.round(stroke * 1000) / 1000 }
}
