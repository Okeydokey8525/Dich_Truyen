import type { BubbleShape, SelectionRect } from '@/components/types'

// Đợt 5H: tìm vùng bên trong bong bóng thoại quanh một khung chữ OCR, để xếp chữ dịch
// vào đúng bong bóng (to hơn, xuống hàng theo bề rộng bong bóng) thay vì khung chữ gốc hẹp.
// Cách làm: cắt ảnh quanh khung chữ, tô loang từ khung chữ ra các điểm cùng màu nền
// cho tới viền bong bóng; lấp lỗ (nét chữ sót lại); trong các hình chữ nhật nằm gọn trong vùng và chứa
// tâm khung chữ, chọn hình cho cỡ chữ ước tính lớn nhất với chính câu dịch (số ký tự, từ dài nhất).
// Bong bóng hở hoặc chữ trên nền trơn: vùng tô dừng ở mép vùng cắt; vẫn dùng được vì cả vùng cùng màu nền.
// Không tìm được (nền tranh rối, ảnh khác nguồn) → null, trình đọc thu chữ trong khung OCR.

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
  lineBoxes: SelectionRect[] = [],
): (SelectionRect & { shape?: BubbleShape }) | null {
  // Bản chạy local ghi thời gian để đo (performance.getEntriesByName('readora-bubble')).
  if (process.env.NODE_ENV === 'production') return findBubbleInteriorCore(source, box, imageWidth, imageHeight, text, obstacles, lineBoxes)
  const start = performance.now()
  const result = findBubbleInteriorCore(source, box, imageWidth, imageHeight, text, obstacles, lineBoxes)
  performance.measure('readora-bubble', { start, detail: { found: Boolean(result), reason: lastReason } })
  return result
}

export function sharesClosedBubble(
  source: CanvasImageSource,
  imageWidth: number,
  imageHeight: number,
  first: SelectionRect,
  second: SelectionRect,
) {
  const x = Math.min(first.x, second.x)
  const y = Math.min(first.y, second.y)
  const bounds = {
    x, y,
    width: Math.max(first.x + first.width, second.x + second.width) - x,
    height: Math.max(first.y + first.height, second.y + second.height) - y,
  }
  return Boolean(findBubbleInteriorCore(source, bounds, imageWidth, imageHeight, '', [], [], [first, second]))
}

function findBubbleInteriorCore(
  source: CanvasImageSource,
  box: SelectionRect,
  imageWidth: number,
  imageHeight: number,
  text: string,
  obstacles: SelectionRect[],
  lineBoxes: SelectionRect[],
  sharedLines?: [SelectionRect, SelectionRect],
): (SelectionRect & { shape?: BubbleShape }) | null {
  if (!imageWidth || !imageHeight || box.width < 4 || box.height < 4) return null
  if (box.width * box.height > imageWidth * imageHeight * 0.2) return fail('bigbox')

  // Vùng cắt giới hạn luôn độ nới tối đa khi chữ nằm trên nền trơn/bong bóng hở.
  const padX = Math.max(24, box.width * 0.7, box.height * 0.7)
  const padY = Math.max(24, box.height * 1.2, box.width * (sharedLines ? 0.9 : 0.5))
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
  const eligible = new Uint8Array(total)
  const lightBackground = Math.min(bgR, bgG, bgB) >= 190
  for (let index = 0; index < total; index += 1) {
    const x = index % width
    const y = (index - x) / width
    if (blocked[index] && !inBox(x, y)) continue
    const offset = index * 4
    const drift = Math.abs(pixels[offset] - bgR) + Math.abs(pixels[offset + 1] - bgG) + Math.abs(pixels[offset + 2] - bgB)
    if (drift < COLOR_TOLERANCE) {
      eligible[index] = 1
    } else if (lightBackground && drift < 132 && x > 0 && x < width - 1 && y > 0 && y < height - 1) {
      // Quầng trắng mờ: chấp nhận nền đổi từ từ, nhưng dừng ở nét viền và ở một giới hạn màu tuyệt đối.
      const difference = (a: number, b: number) =>
        Math.abs(pixels[a * 4] - pixels[b * 4]) + Math.abs(pixels[a * 4 + 1] - pixels[b * 4 + 1]) + Math.abs(pixels[a * 4 + 2] - pixels[b * 4 + 2])
      if (difference(index - 1, index + 1) < 105 && difference(index - width, index + width) < 105) eligible[index] = 1
    }
  }

  // Cắt các khe thông hẹp trước khi loang, để đường răng cưa hở không dẫn loang sang nền bên cạnh.
  const narrow = Math.min(boxRight - boxLeft, boxBottom - boxTop) < 16 ? 1 : 2
  const passable = new Uint8Array(total)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x
      // Đợt 10E: trong khung chữ, khe trắng hẹp là khoảng giữa các chữ (chữ đậm, dòng sát nhau), không phải
      // chỗ hở của viền. Giữ chúng để vùng loang nối được hết nền trong bong bóng.
      if (inBox(x, y)) { passable[index] = eligible[index]; continue }
      passable[index] = eligible[index] && eligible[y * width + Math.max(0, x - narrow)] &&
        eligible[y * width + Math.min(width - 1, x + narrow)] &&
        eligible[Math.max(0, y - narrow) * width + x] &&
        eligible[Math.min(height - 1, y + narrow) * width + x] ? 1 : 0
    }
  }
  // Chọn vùng liên thông phủ nhiều nền nhất giữa khung OCR, bỏ các lỗ nhỏ bên trong chữ.
  const centerWorkX = Math.round((boxLeft + boxRight) / 2)
  const centerWorkY = Math.round((boxTop + boxBottom) / 2)
  const innerX = Math.floor((boxRight - boxLeft) * 0.16)
  const innerY = Math.floor((boxBottom - boxTop) * 0.16)
  const mask = new Uint8Array(total)
  const visited = new Uint8Array(total)
  const queue = new Int32Array(total)
  let bestCoverage = 0
  let bestSize = 0
  let head = 0
  let tail = 0
  const inCore = (x: number, y: number) =>
    x >= boxLeft + innerX && x <= boxRight - innerX && y >= boxTop + innerY && y <= boxBottom - innerY
  for (let y = boxTop + innerY; y <= boxBottom - innerY; y += 1) {
    for (let x = boxLeft + innerX; x <= boxRight - innerX; x += 1) {
      const seed = y * width + x
      if (!passable[seed] || visited[seed]) continue
      head = 0
      tail = 1
      queue[0] = seed
      visited[seed] = 1
      let coverage = 0
      while (head < tail) {
        const current = queue[head++]
        const px = current % width
        const py = (current - px) / width
        if (inCore(px, py)) coverage += 1
        if (px === 0 || py === 0 || px === width - 1 || py === height - 1) continue
        for (const next of [current - 1, current + 1, current - width, current + width]) {
          if (visited[next] || !passable[next]) continue
          visited[next] = 1
          queue[tail++] = next
        }
      }
      if (coverage < bestCoverage || (coverage === bestCoverage && tail <= bestSize)) continue
      bestCoverage = coverage
      bestSize = tail
      mask.fill(0)
      for (let i = 0; i < tail; i += 1) mask[queue[i]] = 1
    }
  }
  if (!bestSize) return fail('seed')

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

  // Nếu vùng loang chạm mép vùng cắt, giới hạn hướng đó bằng các dòng OCR. Bỏ giá trị cực trị
  // khi có nhiều dòng, vì ký tự nhiễu sát viền có thể làm một khung Lens lệch ra ngoài.
  const reachesLeft = Array.from({ length: height }, (_, y) => mask[y * width]).some(Boolean)
  const reachesRight = Array.from({ length: height }, (_, y) => mask[y * width + width - 1]).some(Boolean)
  const reachesTop = mask.subarray(0, width).some(Boolean)
  const reachesBottom = mask.subarray(total - width).some(Boolean)
  if (sharedLines) {
    if (!lightBackground || reachesLeft || reachesRight || reachesTop || reachesBottom) return null
    // Các tâm và phần giữa của hai dòng phải cùng thuộc một vùng trắng khép kín.
    // Nét chữ là lỗ nhỏ đã lấp; viền ngăn hai bong bóng vẫn nối ra ngoài vùng loang.
    return sharedLines.every((line) => {
      const y = Math.round((line.y + line.height / 2 - top) * scale)
      const pad = line.height * 0.4
      const x0 = Math.max(0, Math.floor((line.x - left - pad) * scale))
      const x1 = Math.min(width, Math.ceil((line.x + line.width - left + pad) * scale))
      const y0 = Math.max(0, Math.floor((line.y - top - pad) * scale))
      const y1 = Math.min(height, Math.ceil((line.y + line.height - top + pad) * scale))
      let coverage = 0
      for (let row = y0; row < y1; row += 1) {
        for (let x = x0; x < x1; x += 1) coverage += mask[row * width + x]
      }
      if (coverage < (x1 - x0) * (y1 - y0) * 0.15) return false
      return [0.25, 0.5, 0.75].every((position) => {
        const x = Math.round((line.x + line.width * position - left) * scale)
        return x >= 0 && x < width && y >= 0 && y < height && outside[y * width + x] === 0
      })
    }) ? box : null
  }
  const innerEdge = (values: number[], edge: number, leading: boolean) => {
    if (values.length < 4) return edge
    values.sort((a, b) => leading ? a - b : b - a)
    return values[1]
  }
  const softPad = Math.max(1, (boxRight - boxLeft) * 0.04)
  const safeLeft = reachesLeft ? innerEdge(lineBoxes.map((line) => (line.x - left) * scale), boxLeft, true) - softPad : 0
  const safeRight = reachesRight ? innerEdge(lineBoxes.map((line) => (line.x + line.width - left) * scale), boxRight, false) + softPad : width
  const safeTop = reachesTop ? boxTop - narrow : 0
  const safeBottom = reachesBottom ? boxBottom + narrow : height
  const distance = new Uint16Array(total)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x
      if (outside[index] || (blocked[index] && !inBox(x, y)) || x < safeLeft || x >= safeRight || y < safeTop || y >= safeBottom) continue
      distance[index] = Math.min(
        x > 0 ? distance[index - 1] + 1 : 255,
        y > 0 ? distance[index - width] + 1 : 255,
      )
    }
  }
  for (let y = height - 1; y >= 0; y -= 1) {
    for (let x = width - 1; x >= 0; x -= 1) {
      const index = y * width + x
      distance[index] = Math.min(
        distance[index],
        x + 1 < width ? distance[index + 1] + 1 : 255,
        y + 1 < height ? distance[index + width] + 1 : 255,
      )
      outside[index] = distance[index] <= narrow ? 1 : 0
    }
  }

  // 3) Lấy khoảng liền theo từng hàng sau khi co vào trong; dùng cùng mặt nạ cho hình chữ nhật.
  // Đợt 10E: tâm khung chữ có thể rơi đúng vào nét chữ dày hoặc khe hẹp bị co mất. Khi đó lấy điểm
  // trong vùng gần tâm nhất, vẫn thuộc lõi khung chữ (bỏ 16 % mỗi mép), thay vì bỏ cả bong bóng.
  let shapeColumn = centerWorkX
  let shapeRow = centerWorkY
  if (outside[shapeRow * width + shapeColumn]) {
    let bestDistance = Infinity
    for (let y = boxTop + innerY; y <= boxBottom - innerY; y += 1) {
      for (let x = boxLeft + innerX; x <= boxRight - innerX; x += 1) {
        if (outside[y * width + x]) continue
        const distance = (x - centerWorkX) ** 2 + (y - centerWorkY) ** 2
        if (distance < bestDistance) { bestDistance = distance; shapeColumn = x; shapeRow = y }
      }
    }
    if (!Number.isFinite(bestDistance)) return fail('center')
  }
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
      ...(reachesTop || reachesBottom || reachesLeft || reachesRight ? { open: true } : {}),
    }
    : undefined

  // 4) Hình chữ nhật lớn nhất nằm trong vùng (thuật toán cột cao + ngăn xếp, mỗi hàng một lượt).
  const heights = new Int32Array(width)
  const stack = new Int32Array(width + 1)
  // Chỉ nhận hình chứa tâm khung chữ (bong bóng hở / nền trơn vẫn dùng được, vì toàn vùng cùng màu nền).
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
        if (startX <= shapeColumn && shapeColumn < x && y - h + 1 <= shapeRow && shapeRow <= y) {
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

  // Vùng tìm được phải đủ lớn và chứa điểm neo trong lõi khung chữ, nếu không coi như không chắc.
  const centerX = left + (shapeColumn + 0.5) / scale
  const centerY = top + (shapeRow + 0.5) / scale
  const containsCenter = centerX >= result.x && centerX <= result.x + result.width && centerY >= result.y && centerY <= result.y + result.height
  if (!containsCenter) return fail('center')
  if (result.width * result.height < box.width * box.height * 0.35) return fail('small')
  lastReason = 'ok'
  return {
    ...(shape ? { shape } : {}),
    x: Math.round(result.x),
    y: Math.round(result.y),
    width: Math.round(result.width),
    height: Math.round(result.height),
  }
}
