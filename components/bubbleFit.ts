import type { BubbleShape, SelectionRect } from '@/components/types'

// Đợt 5H: tìm vùng bên trong bong bóng thoại quanh một khung chữ OCR, để xếp chữ dịch
// vào đúng bong bóng (to hơn, xuống hàng theo bề rộng bong bóng) thay vì khung chữ gốc hẹp.
// Cách làm: cắt ảnh quanh khung chữ, tô loang từ khung chữ ra các điểm cùng màu nền
// cho tới viền bong bóng; lấp lỗ (nét chữ sót lại); trong các hình chữ nhật nằm gọn trong vùng và chứa
// tâm khung chữ, chọn hình cho cỡ chữ ước tính lớn nhất với chính câu dịch (số ký tự, từ dài nhất).
// Bong bóng hở hoặc chữ trên nền trơn: vùng tô dừng ở mép vùng cắt; vẫn dùng được vì cả vùng cùng màu nền.
// Không tìm được (nền tranh rối, ảnh khác nguồn) → null, trình đọc giữ cách xếp cũ theo khung chữ.

const MAX_WORK_SIZE = 240
let lastReason = ''
const fail = (reason: string) => { lastReason = reason; return null }
const COLOR_TOLERANCE = 90 // tổng chênh lệch R+G+B so với màu nền

export function findBubbleInterior(
  source: CanvasImageSource,
  box: SelectionRect,
  imageWidth: number,
  imageHeight: number,
  text = '',
  // Khung chữ của các ô khác trên cùng trang: không được lấn vào (chữ trên nền trơn nằm sát nhau).
  obstacles: SelectionRect[] = [],
): (SelectionRect & { shape?: BubbleShape }) | null {
  // Bản chạy local ghi thời gian để đo (performance.getEntriesByName('readora-bubble')).
  if (process.env.NODE_ENV === 'production') return findBubbleInteriorCore(source, box, imageWidth, imageHeight, text, obstacles)
  const start = performance.now()
  const result = findBubbleInteriorCore(source, box, imageWidth, imageHeight, text, obstacles)
  performance.measure('readora-bubble', { start, detail: { found: Boolean(result), reason: lastReason } })
  return result
}

function findBubbleInteriorCore(
  source: CanvasImageSource,
  box: SelectionRect,
  imageWidth: number,
  imageHeight: number,
  text: string,
  obstacles: SelectionRect[],
): (SelectionRect & { shape?: BubbleShape }) | null {
  if (!imageWidth || !imageHeight || box.width < 4 || box.height < 4) return null
  if (box.width * box.height > imageWidth * imageHeight * 0.2) return fail('bigbox')

  // Vùng cắt giới hạn luôn độ nới tối đa khi chữ nằm trên nền trơn/bong bóng hở.
  const padX = Math.max(24, box.width * 0.7, box.height * 0.7)
  const padY = Math.max(24, box.height * 1.2, box.width * 0.5)
  const left = Math.max(0, Math.floor(box.x - padX))
  const top = Math.max(0, Math.floor(box.y - padY))
  const right = Math.min(imageWidth, Math.ceil(box.x + box.width + padX))
  const bottom = Math.min(imageHeight, Math.ceil(box.y + box.height + padY))
  const regionWidth = right - left
  const regionHeight = bottom - top
  if (regionWidth < 8 || regionHeight < 8) return null

  const scale = Math.min(1, MAX_WORK_SIZE / Math.max(regionWidth, regionHeight))
  const width = Math.max(8, Math.round(regionWidth * scale))
  const height = Math.max(8, Math.round(regionHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  let pixels: Uint8ClampedArray
  try {
    context.drawImage(source, left, top, regionWidth, regionHeight, 0, 0, width, height)
    pixels = context.getImageData(0, 0, width, height).data
  } catch {
    return null // ảnh khác nguồn không cho đọc điểm ảnh
  }

  // Khung chữ trong hệ tọa độ làm việc.
  const boxLeft = Math.max(0, Math.floor((box.x - left) * scale))
  const boxTop = Math.max(0, Math.floor((box.y - top) * scale))
  const boxRight = Math.min(width - 1, Math.ceil((box.x + box.width - left) * scale))
  const boxBottom = Math.min(height - 1, Math.ceil((box.y + box.height - top) * scale))
  if (boxRight - boxLeft < 2 || boxBottom - boxTop < 2) return null

  // Màu nền: trung vị một dải mỏng ngay ngoài khung chữ.
  const reds: number[] = []
  const greens: number[] = []
  const blues: number[] = []
  const ring = 3
  for (let y = Math.max(0, boxTop - ring); y <= Math.min(height - 1, boxBottom + ring); y += 1) {
    for (let x = Math.max(0, boxLeft - ring); x <= Math.min(width - 1, boxRight + ring); x += 1) {
      if (x >= boxLeft && x <= boxRight && y >= boxTop && y <= boxBottom) continue
      const offset = (y * width + x) * 4
      reds.push(pixels[offset])
      greens.push(pixels[offset + 1])
      blues.push(pixels[offset + 2])
    }
  }
  if (reds.length < 8) return null
  const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]
  const bgR = median(reds)
  const bgG = median(greens)
  const bgB = median(blues)

  const total = width * height
  const inBox = (x: number, y: number) => x >= boxLeft && x <= boxRight && y >= boxTop && y <= boxBottom
  const blocked = new Uint8Array(total)
  for (const other of obstacles) {
    const ox0 = Math.max(0, Math.floor((other.x - left) * scale) - 2)
    const oy0 = Math.max(0, Math.floor((other.y - top) * scale) - 2)
    const ox1 = Math.min(width - 1, Math.ceil((other.x + other.width - left) * scale) + 2)
    const oy1 = Math.min(height - 1, Math.ceil((other.y + other.height - top) * scale) + 2)
    for (let y = oy0; y <= oy1; y += 1) for (let x = ox0; x <= ox1; x += 1) blocked[y * width + x] = 1
  }
  const passable = (index: number) => {
    const x = index % width
    const y = (index - x) / width
    // Trong khung chữ cũng chỉ đi qua điểm cùng màu nền: khung chữ là hình chữ nhật, góc của nó có thể thò
    // ra ngoài viền bong bóng elip (đợt 5I-2, manhwa bong bóng to). Nét chữ thành lỗ, bước 2 lấp lại.
    if (blocked[index] && !inBox(x, y)) return false
    const offset = index * 4
    return Math.abs(pixels[offset] - bgR) + Math.abs(pixels[offset + 1] - bgG) + Math.abs(pixels[offset + 2] - bgB) < COLOR_TOLERANCE
  }

  // 1) Tô loang từ khung chữ.
  const mask = new Uint8Array(total)
  const queue = new Int32Array(total)
  let head = 0
  let tail = 0
  // Điểm bắt đầu: điểm cùng màu nền ở phần giữa khung chữ (thu 20 % mỗi phía), tránh các góc khung có thể
  // nằm ngoài bong bóng; không có thì lấy mọi điểm cùng màu nền trong khung, rồi mới tới cả khung như cũ.
  const seedFrom = (inset: number, needPassable: boolean) => {
    const insetX = Math.floor((boxRight - boxLeft) * inset)
    const insetY = Math.floor((boxBottom - boxTop) * inset)
    for (let y = boxTop + insetY; y <= boxBottom - insetY; y += 1) {
      for (let x = boxLeft + insetX; x <= boxRight - insetX; x += 1) {
        const index = y * width + x
        if (mask[index] || (needPassable && !passable(index))) continue
        mask[index] = 1
        queue[tail++] = index
      }
    }
  }
  seedFrom(0.2, true)
  if (tail === 0) seedFrom(0, true)
  if (tail === 0) seedFrom(0, false)
  while (head < tail) {
    const current = queue[head++]
    const x = current % width
    const y = (current - x) / width
    if (x === 0 || y === 0 || x === width - 1 || y === height - 1) continue // tới mép vùng cắt: dừng ở đó
    for (const next of [current - 1, current + 1, current - width, current + width]) {
      if (mask[next] || !passable(next)) continue
      mask[next] = 1
      queue[tail++] = next
    }
  }

  // 2) Lấp lỗ: điểm không thuộc vùng mà không nối được ra mép vùng cắt là nét sót lại bên trong.
  const outside = new Uint8Array(total)
  head = 0
  tail = 0
  for (let x = 0; x < width; x += 1) {
    for (const y of [0, height - 1]) {
      const index = y * width + x
      if (!mask[index] && !outside[index]) { outside[index] = 1; queue[tail++] = index }
    }
  }
  for (let y = 0; y < height; y += 1) {
    for (const x of [0, width - 1]) {
      const index = y * width + x
      if (!mask[index] && !outside[index]) { outside[index] = 1; queue[tail++] = index }
    }
  }
  while (head < tail) {
    const current = queue[head++]
    const x = current % width
    const y = (current - x) / width
    if (x > 0 && !mask[current - 1] && !outside[current - 1]) { outside[current - 1] = 1; queue[tail++] = current - 1 }
    if (x < width - 1 && !mask[current + 1] && !outside[current + 1]) { outside[current + 1] = 1; queue[tail++] = current + 1 }
    if (y > 0 && !mask[current - width] && !outside[current - width]) { outside[current - width] = 1; queue[tail++] = current - width }
    if (y < height - 1 && !mask[current + width] && !outside[current + width]) { outside[current + width] = 1; queue[tail++] = current + width }
  }

  // 3) Hình dạng (đợt 5H-2): từ hàng tâm khung chữ đi lên/xuống, mỗi hàng lấy đoạn liền chứa cột tâm.
  const shapeColumn = Math.round((boxLeft + boxRight) / 2)
  const shapeRow = Math.round((boxTop + boxBottom) / 2)
  const spanAt = (y: number): [number, number] | null => {
    if (outside[y * width + shapeColumn]) return null
    let l = shapeColumn
    let r = shapeColumn
    while (l > 0 && !outside[y * width + l - 1]) l -= 1
    while (r < width - 1 && !outside[y * width + r + 1]) r += 1
    return [l, r]
  }
  let shapeTopRow = shapeRow
  while (shapeTopRow > 0 && spanAt(shapeTopRow - 1)) shapeTopRow -= 1
  let shapeBottomRow = shapeRow
  while (shapeBottomRow < height - 1 && spanAt(shapeBottomRow + 1)) shapeBottomRow += 1
  const shapeLeft: number[] = []
  const shapeRight: number[] = []
  // Bỏ 1 hàng mỗi đầu và 1 điểm mỗi bên (mép khử răng cưa của viền).
  for (let y = shapeTopRow + 1; y <= shapeBottomRow - 1; y += 1) {
    const span = spanAt(y) as [number, number]
    shapeLeft.push(Math.round((left + (span[0] + 1) / scale) * 10) / 10)
    shapeRight.push(Math.round((left + span[1] / scale) * 10) / 10)
  }
  const shape: BubbleShape | undefined = shapeLeft.length >= 3
    ? {
      top: Math.round((top + (shapeTopRow + 1) / scale) * 10) / 10,
      rowHeight: Math.round((1 / scale) * 1000) / 1000,
      left: shapeLeft,
      right: shapeRight,
      ...(shapeTopRow === 0 || shapeBottomRow === height - 1 ? { open: true } : {}),
    }
    : undefined

  // 4) Hình chữ nhật lớn nhất nằm trong vùng (thuật toán cột cao + ngăn xếp, mỗi hàng một lượt).
  const heights = new Int32Array(width)
  const stack = new Int32Array(width + 1)
  // Chỉ nhận hình chứa tâm khung chữ (bong bóng hở / nền trơn vẫn dùng được, vì toàn vùng cùng màu nền).
  const centerWorkX = Math.round((boxLeft + boxRight) / 2)
  const centerWorkY = Math.round((boxTop + boxBottom) / 2)
  // Cỡ chữ ước tính (đơn vị điểm làm việc) khi xếp câu dịch vào hình w×h: giới hạn bởi diện tích,
  // bởi từ dài nhất (không cắt đôi từ) và bởi chiều cao một dòng. Không đặt trần ở đây (cỡ hiển thị
  // do overlayLayout giới hạn), nên hình cho chữ to nhất thắng.
  const words = text.split(/\s+/).filter(Boolean)
  const charCount = Math.max(1, text.replace(/\s+/g, ' ').trim().length)
  const longestWord = Math.max(1, ...words.map((word) => word.length))
  const estimateFont = (w: number, h: number) => text
    ? Math.min(Math.sqrt((w * h) / (0.75 * charCount)), w / (0.65 * longestWord), h / 1.15)
    : w * h
  let best = { score: -1, area: 0, x: 0, y: 0, w: 0, h: 0 }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      heights[x] = outside[y * width + x] ? 0 : heights[x] + 1
    }
    let top = 0
    for (let x = 0; x <= width; x += 1) {
      const current = x === width ? 0 : heights[x]
      while (top > 0 && heights[stack[top - 1]] >= current) {
        const h = heights[stack[--top]]
        const startX = top > 0 ? stack[top - 1] + 1 : 0
        const w = x - startX
        if (startX <= centerWorkX && centerWorkX < x && y - h + 1 <= centerWorkY && centerWorkY <= y) {
          const score = Math.round(estimateFont(w, h) * 4) / 4
          // Bằng điểm (thường cùng chạm trần): chọn hình rộng hơn rồi thấp hơn, chữ ít dòng và gọn.
          if (score > best.score || (score === best.score && (w > best.w || (w === best.w && h < best.h)))) {
            best = { score, area: h * w, x: startX, y: y - h + 1, w, h }
          }
        }
      }
      stack[top++] = x
    }
  }
  if (best.area === 0) return null

  // Chừa 1 điểm làm việc mỗi phía (mép khử răng cưa của viền).
  const rx = best.x + 1
  const ry = best.y + 1
  const rw = best.w - 2
  const rh = best.h - 2
  if (rw < 2 || rh < 2) return null
  const result = {
    x: left + rx / scale,
    y: top + ry / scale,
    width: rw / scale,
    height: rh / scale,
  }

  // Vùng tìm được phải đủ lớn và chứa tâm khung chữ, nếu không coi như không chắc.
  const centerX = box.x + box.width / 2
  const centerY = box.y + box.height / 2
  const containsCenter = centerX >= result.x && centerX <= result.x + result.width && centerY >= result.y && centerY <= result.y + result.height
  if (!containsCenter) return fail('center')
  if (result.width * result.height < box.width * box.height * 0.8) return fail('small')
  lastReason = 'ok'
  return {
    ...(shape ? { shape } : {}),
    x: Math.round(result.x),
    y: Math.round(result.y),
    width: Math.round(result.width),
    height: Math.round(result.height),
  }
}
