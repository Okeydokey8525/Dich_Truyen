import type { BubbleShape, SelectionRect } from '@/components/types'

// Xóa nét chữ gốc quanh một vùng chữ, trả về một "miếng vá" (ảnh nhỏ) đặt đè lên đúng chỗ đó.
// Cây phân loại nền (đo trên dải viền quanh khung chữ, nơi gần như chỉ có nền):
// - phẳng / chuyển màu: khớp một mặt phẳng màu (a + b·x + c·y cho từng kênh) → điểm ảnh lệch
//   xa mặt phẳng là nét chữ → nới mask 1 px → tô bằng màu của mặt phẳng; phần nền giữ nguyên.
// - phức tạp (hình vẽ, chấm tram, hiệu ứng): tìm "màu chữ" (màu có nhiều trong khung chữ mà hiếm ở
//   dải viền: ruột chữ + viền chữ của lời dẫn viết thẳng lên tranh màu), chỉ tô lại các điểm đó bằng
//   màu lan từ xung quanh (kim tự tháp thu nhỏ + làm mịn, giống inpainting Telea nhưng nhẹ), hình vẽ
//   giữa các nét chữ giữ nguyên. Không tách được màu chữ (chữ đen/trắng trên tranh, chữ trắng viền
//   đen trên tram) thì tách nét theo độ sáng: chia sáng/tối (Otsu), giữ các mảng cỡ một chữ cái
//   (nằm trọn trong vùng các dòng chữ Lens, không cao quá 1,35 dòng) — nét vẽ và viền khung thoại chạy
//   ra ngoài nên không bị xóa. Nếu không tách được nét, giữ nguyên ảnh gốc.

export type ErasePatch = {
  url: string
  x: number
  y: number
  width: number
  height: number
  mode: 'flat' | 'gradient' | 'complex'
  method: 'color' | 'glyph' | 'bubble'
  /** Độ sáng trung bình của khung chữ sau khi xóa (0–255). */
  luma: number
}

const MAX_WORK_SIZE = 360

type GlyphBand = { left: number; top: number; right: number; bottom: number; lineHeight: number; inkLeft: number; inkRight: number }

// Theo nét đậm tới hết thành phần liên thông để nhận ra đường viền hoặc tóc đi xuyên qua khung OCR.
// Chỉ nhận thành phần có kích thước chữ và nằm trong một dòng, kể cả nét thò khỏi khung Lens một đoạn.
function traceGlyphs(
  candidate: Uint8Array, width: number, height: number, bands: GlyphBand[],
): Uint8Array {
  const mask = new Uint8Array(candidate.length)
  const visited = new Uint8Array(candidate.length)
  const queue = new Int32Array(candidate.length)
  for (const band of bands) {
    for (let y = Math.max(0, Math.floor(band.top)); y < Math.min(height, Math.ceil(band.bottom)); y += 1) {
      for (let x = Math.max(0, Math.floor(band.left)); x < Math.min(width, Math.ceil(band.right)); x += 1) {
        const start = y * width + x
        if (visited[start] || candidate[start] < 2) continue
        let count = 0
        let length = 1
        let left = x
        let top = y
        let right = x
        let bottom = y
        let hasInkCore = false
        queue[0] = start
        visited[start] = 1
        while (count < length) {
          const index = queue[count++]
          if (candidate[index] === 3) hasInkCore = true
          const px = index % width
          const py = (index - px) / width
          left = Math.min(left, px)
          top = Math.min(top, py)
          right = Math.max(right, px)
          bottom = Math.max(bottom, py)
          for (let ny = Math.max(0, py - 1); ny <= Math.min(height - 1, py + 1); ny += 1) {
            for (let nx = Math.max(0, px - 1); nx <= Math.min(width - 1, px + 1); nx += 1) {
              const next = ny * width + nx
              if (visited[next] || candidate[next] < 2) continue
              visited[next] = 1
              queue[length++] = next
            }
          }
        }
        const inkHeight = bottom - top + 1
        const inkWidth = right - left + 1
        const fitsLine = bands.some((line) =>
          left >= Math.floor(line.left) && top >= Math.floor(line.top) &&
          right < Math.ceil(line.right) && bottom < Math.ceil(line.bottom) &&
          inkHeight <= line.lineHeight * 1.22 &&
          // Chữ in đậm có thể dính thành cả từ. Chỉ nhận nét rộng nếu nằm trong hai đầu OCR
          // và đủ cao để phân biệt với một nét viền ngang.
          (inkWidth <= line.lineHeight * 2.5 ||
            (left >= Math.floor(line.inkLeft) - 1 && right <= Math.ceil(line.inkRight) + 1 && inkHeight >= line.lineHeight * 0.5)))
        if (!hasInkCore || !fitsLine || count < 2 || left === 0 || top === 0 || right === width - 1 || bottom === height - 1) continue
        for (let i = 0; i < count; i += 1) mask[queue[i]] = 1
      }
    }
  }
  // Chừa hai điểm ảnh cho răng cưa và nội suy khi trình đọc thu/phóng. Giữ lại các nét đậm
  // bị loại ở lượt dò, kể cả điểm mờ sát nét đó.
  const target = mask.slice()
  const radius = 2
  const protectedEdges = new Uint8Array(candidate.length)
  for (let index = 0; index < candidate.length; index += 1) {
    if (candidate[index] < 2 || mask[index]) continue
    const x = index % width
    const y = (index - x) / width
    for (let ny = Math.max(0, y - 1); ny <= Math.min(height - 1, y + 1); ny += 1) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(width - 1, x + 1); nx += 1) {
        const next = ny * width + nx
        if (candidate[next] && !mask[next]) protectedEdges[next] = 1
      }
    }
  }
  for (let index = 0; index < mask.length; index += 1) {
    if (!mask[index]) continue
    const x = index % width
    const y = (index - x) / width
    for (let ny = Math.max(0, y - radius); ny <= Math.min(height - 1, y + radius); ny += 1) {
      for (let nx = Math.max(0, x - radius); nx <= Math.min(width - 1, x + radius); nx += 1) {
        const next = ny * width + nx
        if (!protectedEdges[next]) target[next] = 1
      }
    }
  }
  return target
}

type Plane = [number, number, number] // a, b, c

// Giải hệ 3×3 (phương trình chuẩn của bình phương tối thiểu) bằng quy tắc Cramer.
const solve3 = (m: number[][], v: number[]): Plane | null => {
  const det = (a: number[][]) =>
    a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) -
    a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) +
    a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])
  const d = det(m)
  if (Math.abs(d) < 1e-9) return null
  const replace = (column: number) => m.map((row, index) => row.map((value, j) => (j === column ? v[index] : value)))
  return [det(replace(0)) / d, det(replace(1)) / d, det(replace(2)) / d]
}

// Lan màu vào các điểm chưa biết: thu nhỏ dần (trung bình các điểm đã biết) tới khi mọi ô có
// giá trị, rồi phóng ngược lên, chỉ ghi vào điểm chưa biết; cuối cùng làm mịn vài vòng.
const pyramidFill = (rgb: Float32Array, known: Uint8Array, width: number, height: number) => {
  let unknownCount = 0
  for (let index = 0; index < known.length; index += 1) if (!known[index]) unknownCount += 1
  if (unknownCount === 0 || unknownCount === known.length) return

  const levels: Array<{ rgb: Float32Array; known: Uint8Array; width: number; height: number }> = [
    { rgb, known, width, height },
  ]
  while (true) {
    const level = levels[levels.length - 1]
    let missing = false
    for (let index = 0; index < level.known.length; index += 1) {
      if (!level.known[index]) { missing = true; break }
    }
    if (!missing || (level.width === 1 && level.height === 1)) break
    const nextWidth = Math.max(1, Math.ceil(level.width / 2))
    const nextHeight = Math.max(1, Math.ceil(level.height / 2))
    const nextRgb = new Float32Array(nextWidth * nextHeight * 3)
    const nextKnown = new Uint8Array(nextWidth * nextHeight)
    for (let y = 0; y < nextHeight; y += 1) {
      for (let x = 0; x < nextWidth; x += 1) {
        let count = 0
        let r = 0
        let g = 0
        let b = 0
        for (let dy = 0; dy < 2; dy += 1) {
          for (let dx = 0; dx < 2; dx += 1) {
            const sx = x * 2 + dx
            const sy = y * 2 + dy
            if (sx >= level.width || sy >= level.height) continue
            const source = sy * level.width + sx
            if (!level.known[source]) continue
            r += level.rgb[source * 3]
            g += level.rgb[source * 3 + 1]
            b += level.rgb[source * 3 + 2]
            count += 1
          }
        }
        if (count) {
          const target = y * nextWidth + x
          nextRgb[target * 3] = r / count
          nextRgb[target * 3 + 1] = g / count
          nextRgb[target * 3 + 2] = b / count
          nextKnown[target] = 1
        }
      }
    }
    levels.push({ rgb: nextRgb, known: nextKnown, width: nextWidth, height: nextHeight })
  }

  for (let levelIndex = levels.length - 2; levelIndex >= 0; levelIndex -= 1) {
    const level = levels[levelIndex]
    const coarse = levels[levelIndex + 1]
    for (let y = 0; y < level.height; y += 1) {
      for (let x = 0; x < level.width; x += 1) {
        const target = y * level.width + x
        if (level.known[target]) continue
        // Nội suy song tuyến từ tầng thô hơn.
        const cx = Math.min(coarse.width - 1, Math.max(0, (x + 0.5) / 2 - 0.5))
        const cy = Math.min(coarse.height - 1, Math.max(0, (y + 0.5) / 2 - 0.5))
        const x0 = Math.floor(cx)
        const y0 = Math.floor(cy)
        const x1 = Math.min(coarse.width - 1, x0 + 1)
        const y1 = Math.min(coarse.height - 1, y0 + 1)
        const fx = cx - x0
        const fy = cy - y0
        for (let channel = 0; channel < 3; channel += 1) {
          const top = coarse.rgb[(y0 * coarse.width + x0) * 3 + channel] * (1 - fx) + coarse.rgb[(y0 * coarse.width + x1) * 3 + channel] * fx
          const bottom = coarse.rgb[(y1 * coarse.width + x0) * 3 + channel] * (1 - fx) + coarse.rgb[(y1 * coarse.width + x1) * 3 + channel] * fx
          level.rgb[target * 3 + channel] = top * (1 - fy) + bottom * fy
        }
      }
    }
  }

  // Làm mịn vùng vừa tô (khuếch tán), để không lộ ô vuông của tầng thô.
  for (let iteration = 0; iteration < 12; iteration += 1) {
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const target = y * width + x
        if (known[target]) continue
        for (let channel = 0; channel < 3; channel += 1) {
          let sum = 0
          let count = 0
          if (x > 0) { sum += rgb[(target - 1) * 3 + channel]; count += 1 }
          if (x < width - 1) { sum += rgb[(target + 1) * 3 + channel]; count += 1 }
          if (y > 0) { sum += rgb[(target - width) * 3 + channel]; count += 1 }
          if (y < height - 1) { sum += rgb[(target + width) * 3 + channel]; count += 1 }
          rgb[target * 3 + channel] = sum / count
        }
      }
    }
  }
}

export function eraseTextPatch(
  source: CanvasImageSource,
  box: SelectionRect,
  imageWidth: number,
  imageHeight: number,
  /** Khung từng dòng chữ OCR (Lens), để biết cỡ một dòng; thiếu thì lấy cạnh ngắn của khung. */
  lineBoxes?: SelectionRect[],
  /** Đợt 10E: vùng trong bong bóng (bubbleFit). Hình khép kín nền sáng thì xóa sạch vùng chữ trong hình. */
  bubble?: { shape?: BubbleShape } | null,
): ErasePatch | null {
  if (!imageWidth || !imageHeight || box.width < 2 || box.height < 2) return null
  // Vùng chữ quá lớn (gần cả trang) thường là OCR gom nhầm: không vá để tránh xóa mất hình.
  if (box.width * box.height > imageWidth * imageHeight * 0.25) return null

  const shortSide = Math.min(box.width, box.height)
  const pad = Math.min(32, Math.max(6, Math.round(shortSide * 0.3)))
  const margin = Math.max(2, Math.round(shortSide * 0.06))
  const left = Math.max(0, Math.floor(box.x - pad))
  const top = Math.max(0, Math.floor(box.y - pad))
  const right = Math.min(imageWidth, Math.ceil(box.x + box.width + pad))
  const bottom = Math.min(imageHeight, Math.ceil(box.y + box.height + pad))
  const regionWidth = right - left
  const regionHeight = bottom - top
  if (regionWidth < 4 || regionHeight < 4) return null

  const scale = Math.min(1, MAX_WORK_SIZE / Math.max(regionWidth, regionHeight))
  const width = Math.max(4, Math.round(regionWidth * scale))
  const height = Math.max(4, Math.round(regionHeight * scale))
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  let imageData: ImageData
  try {
    context.drawImage(source, left, top, regionWidth, regionHeight, 0, 0, width, height)
    imageData = context.getImageData(0, 0, width, height)
  } catch {
    return null // ảnh khác nguồn không cho đọc điểm ảnh
  }
  const pixels = imageData.data

  // Đợt 10E: chữ trong bong bóng nền sáng (bubbleFit đã tìm được hình). Biết chắc màu nền là màu bong bóng,
  // nên dùng cách nền phẳng (lần theo nét chữ trong các dòng, bắt được cả chữ chạm sát viền) với màu đó,
  // và tô sạch thêm phần lõi hình bong bóng giao với vùng các dòng chữ (xóa vệt mờ, chữ Lens bỏ sót).
  const bubbleFill = (() => {
    const shape = bubble?.shape
    if (!shape || shape.left.length < 3) return null
    const rows = shape.left.length
    const lines = lineBoxes?.length ? lineBoxes : [box]
    const sizes = lines.map((line) => Math.min(line.width, line.height)).sort((a, b) => a - b)
    const lineSize = Math.max(4, sizes[sizes.length >> 1])
    const growX = lineSize * 0.7
    const growY = lineSize * 0.5
    const inShape = (x: number, y: number) => {
      const ix = left + (x + 0.5) / scale
      const iy = top + (y + 0.5) / scale
      const row = Math.floor((iy - shape.top) / shape.rowHeight)
      return row >= 0 && row < rows && ix >= shape.left[row] && ix <= shape.right[row]
    }
    const inText = (x: number, y: number) => {
      const ix = left + (x + 0.5) / scale
      const iy = top + (y + 0.5) / scale
      return lines.some((line) => ix >= line.x - growX && ix <= line.x + line.width + growX && iy >= line.y - growY && iy <= line.y + line.height + growY)
    }
    const core = new Uint8Array(width * height)
    const background: number[][] = [[], [], []]
    let coreCount = 0
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        if (!inShape(x, y)) continue
        const index = y * width + x
        if (inText(x, y)) { core[index] = 1; coreCount += 1 } else for (let c = 0; c < 3; c += 1) background[c].push(pixels[index * 4 + c])
      }
    }
    if (coreCount < 16 || background[0].length < 24) return null
    const bg = background.map((values) => values.sort((a, b) => a - b)[values.length >> 1])
    if (Math.min(...bg) < 170) return null
    // Phần bong bóng ngoài vùng chữ phải gần như một màu (không có hình vẽ bên trong).
    let close = 0
    for (let i = 0; i < background[0].length; i += 1) {
      if (Math.abs(background[0][i] - bg[0]) + Math.abs(background[1][i] - bg[1]) + Math.abs(background[2][i] - bg[2]) < 45) close += 1
    }
    if (close / background[0].length < 0.85) return null
    // Hình hở (cắt ở mép ảnh/khung) có thể lẫn nền bên ngoài: chỉ lần nét, không tô lõi.
    return { bg, core: shape.open ? null : core }
  })()


  // Khung chữ và vùng được phép xóa (khung chữ nới thêm `margin`) trong hệ tọa độ làm việc.
  const toWork = (value: number, origin: number) => (value - origin) * scale
  const boxLeft = toWork(box.x, left)
  const boxTop = toWork(box.y, top)
  const boxRight = toWork(box.x + box.width, left)
  const boxBottom = toWork(box.y + box.height, top)
  const maskLeft = Math.max(0, Math.floor(boxLeft - margin * scale))
  const maskTop = Math.max(0, Math.floor(boxTop - margin * scale))
  const maskRight = Math.min(width, Math.ceil(boxRight + margin * scale))
  const maskBottom = Math.min(height, Math.ceil(boxBottom + margin * scale))
  const inBox = (x: number, y: number) => x >= boxLeft && x < boxRight && y >= boxTop && y < boxBottom

  // 1. Đo nền trên dải viền (ngoài khung chữ). Dùng thống kê "chịu nhiễu": viền đen của bóng
  //    thoại hay vài nét vẽ lọt vào dải viền là số ít, không được làm hỏng màu nền.
  const ring: number[] = []
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) if (!inBox(x, y)) ring.push(y * width + x)
  }
  if (ring.length < 24) return null
  const channelValue = (index: number, channel: number) => pixels[index * 4 + channel]
  const median = [0, 1, 2].map((channel) => {
    const values = ring.map((index) => channelValue(index, channel)).sort((a, b) => a - b)
    return values[Math.floor(values.length / 2)]
  })
  const colorDistance = (index: number, reference: (channel: number) => number) => {
    let distance = 0
    for (let channel = 0; channel < 3; channel += 1) distance += (channelValue(index, channel) - reference(channel)) ** 2
    return Math.sqrt(distance)
  }
  const INLIER_DISTANCE = 30
  // Độ lệch chuẩn trên các điểm "đúng là nền" và tỉ lệ các điểm đó trong dải viền.
  const fitQuality = (reference: (index: number, channel: number) => number) => {
    let error = 0
    let count = 0
    for (const index of ring) {
      const distance = colorDistance(index, (channel) => reference(index, channel))
      if (distance >= INLIER_DISTANCE) continue
      error += distance * distance
      count += 1
    }
    return { fraction: count / ring.length, std: count ? Math.sqrt(error / (count * 3)) : Infinity }
  }

  // Mặt phẳng màu khớp hai lượt: lượt 2 chỉ dùng các điểm gần mặt phẳng của lượt 1.
  const fitPlanes = (include: (index: number) => boolean) => {
    const normal = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
    const rhs = [[0, 0, 0], [0, 0, 0], [0, 0, 0]] // [kênh][hệ số]
    for (const index of ring) {
      if (!include(index)) continue
      const x = index % width
      const basis = [1, x, (index - x) / width]
      for (let i = 0; i < 3; i += 1) {
        for (let j = 0; j < 3; j += 1) normal[i][j] += basis[i] * basis[j]
        for (let channel = 0; channel < 3; channel += 1) rhs[channel][i] += basis[i] * channelValue(index, channel)
      }
    }
    return [0, 1, 2].map((channel) => solve3(normal, rhs[channel]) ?? [median[channel], 0, 0] as Plane)
  }
  const evaluate = (planes: Plane[], index: number, channel: number) => {
    const x = index % width
    const [a, b, c] = planes[channel]
    return a + b * x + c * ((index - x) / width)
  }
  const firstPlanes = fitPlanes(() => true)
  const robustPlanes = fitPlanes((index) =>
    colorDistance(index, (channel) => evaluate(firstPlanes, index, channel)) < INLIER_DISTANCE * 1.5)

  const flatFit = fitQuality((_, channel) => median[channel])
  const planeFit = fitQuality((index, channel) => evaluate(robustPlanes, index, channel))
  let mode: ErasePatch['mode'] = 'complex'
  let method: ErasePatch['method']
  let planes: Plane[] = robustPlanes
  let planeStd = planeFit.std
  if (bubbleFill) {
    mode = 'flat'
    planes = bubbleFill.bg.map((value) => [value, 0, 0] as Plane)
    planeStd = Math.min(flatFit.std, 6)
  } else if (flatFit.fraction >= 0.75 && flatFit.std < 10) {
    mode = 'flat'
    planes = median.map((value) => [value, 0, 0] as Plane)
    planeStd = flatFit.std
  } else if (planeFit.fraction >= 0.75 && planeFit.std < 16) {
    mode = 'gradient'
  }
  const planeAt = (channel: number, x: number, y: number) => {
    const [a, b, c] = planes[channel]
    return a + b * x + c * y
  }

  // Khi dải viền có một màu nền chiếm đa số (bóng thoại trắng có viền gai đen...), chỉ lan màu
  // từ những điểm gần màu đó; viền đen, gai, nét vẽ không được dùng làm nguồn tô.
  const dominantBackground = mode !== 'gradient' && flatFit.fraction >= 0.5
  const isSource = (index: number) => bubbleFill
    ? colorDistance(index, (channel) => bubbleFill.bg[channel]) < 45
    : !dominantBackground || colorDistance(index, (channel) => median[channel]) < 45
  let target: Uint8Array

  if (mode === 'complex') {
    // 2b. Nền phức tạp: chỉ tô lại các điểm trong mặt nạ màu hoặc mặt nạ nét chữ.
    const rgb = new Float32Array(width * height * 3)
    const known = new Uint8Array(width * height)
    // Đợt 5I-2: thử tách nét chữ theo màu. Lượng tử hóa 16 mức/kênh, so tần suất từng màu trong
    // khung chữ với dải viền: màu chiếm ≥ 0,4 % khung chữ và nhiều gấp ≥ 4 lần ở viền là màu chữ.
    const strokeMask = (() => {
      const bins = 4096
      const binOf = (index: number) => ((pixels[index * 4] >> 4) << 8) | ((pixels[index * 4 + 1] >> 4) << 4) | (pixels[index * 4 + 2] >> 4)
      const ringHist = new Float32Array(bins)
      const boxHist = new Float32Array(bins)
      let boxCount = 0
      for (const index of ring) ringHist[binOf(index)] += 1 / ring.length
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) if (inBox(x, y)) { boxHist[binOf(y * width + x)] += 1; boxCount += 1 }
      }
      if (boxCount < 16) return null
      const textBin = new Uint8Array(bins)
      for (let bin = 0; bin < bins; bin += 1) {
        const share = boxHist[bin] / boxCount
        if (share >= 0.004 && share > ringHist[bin] * 4 + 0.001) textBin[bin] = 1
      }
      const seed = new Uint8Array(width * height)
      let seedCount = 0
      for (let y = maskTop; y < maskBottom; y += 1) {
        for (let x = maskLeft; x < maskRight; x += 1) {
          const index = y * width + x
          if (textBin[binOf(index)]) { seed[index] = 1; if (inBox(x, y)) seedCount += 1 }
        }
      }
      // Ruột chữ nhạt, răng cưa, quầng sáng quanh chữ trải ra nhiều màu, mỗi màu ít: điểm nằm sát nét
      // chữ đã tìm (≤ 3 px) có màu hiếm ở dải viền hoặc nhiều trong khung hơn hẳn ở
      // viền cũng là chữ.
      const rare = (index: number) => {
        const bin = binOf(index)
        return ringHist[bin] < 0.001 || boxHist[bin] / boxCount > ringHist[bin] * 1.5
      }
      const reach = Math.max(1, Math.round(scale * 3))
      const strokeOnly = seed.slice()
      const strokeCount = seedCount
      const near = new Uint8Array(width * height)
      for (let y = maskTop; y < maskBottom; y += 1) {
        for (let x = maskLeft; x < maskRight; x += 1) {
          if (!seed[y * width + x]) continue
          for (let dy = -reach; dy <= reach; dy += 1) {
            for (let dx = -reach; dx <= reach; dx += 1) {
              const nx = x + dx
              const ny = y + dy
              if (nx >= maskLeft && ny >= maskTop && nx < maskRight && ny < maskBottom) near[ny * width + nx] = 1
            }
          }
        }
      }
      let residual = 0
      for (let y = maskTop; y < maskBottom; y += 1) {
        for (let x = maskLeft; x < maskRight; x += 1) {
          const index = y * width + x
          if (seed[index] || !rare(index)) continue
          if (near[index]) { seed[index] = 1; if (inBox(x, y)) seedCount += 1 } else if (inBox(x, y)) residual += 1
        }
      }
      // Chọn mask: bản mở rộng xóa sạch cả quầng sáng quanh chữ. Khi nó phủ quá 60 % khung mà xung
      // quanh là hình vẽ nhiều chi tiết (dưới một nửa dải viền khớp mặt phẳng màu), tô gần cả khung sẽ
      // thành mảng nhòe → chỉ xóa đúng nét chữ để giữ hình; xung quanh gần phẳng (trời, nền nhạt) thì
      // vẫn dùng bản mở rộng.
      // Quá ít điểm: không có màu chữ riêng; nét chữ đã chiếm quá nửa khung: cả khung là một mảng màu
      // lạ (không phải chữ); còn nhiều điểm màu lạ không dính nét chữ: tách màu không sạch. Ba trường
      // hợp này thử tách theo độ sáng.
      const strokeCoverage = strokeCount / boxCount
      if (strokeCoverage < 0.04 || strokeCoverage > 0.6 || residual / boxCount > 0.08) return null
      if (seedCount / boxCount > 0.6 && planeFit.fraction < 0.5) seed.set(strokeOnly)
      // Chữ đen/trắng thuần (màu cũng có nhiều ở viền khung tranh, nền trắng) không tách được theo màu:
      // còn > 6 % điểm rất tối/rất sáng chưa được đánh dấu thì thử tách theo độ sáng.
      let extremeLeft = 0
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          const index = y * width + x
          if (!inBox(x, y) || seed[index]) continue
          const luma = 0.299 * pixels[index * 4] + 0.587 * pixels[index * 4 + 1] + 0.114 * pixels[index * 4 + 2]
          if (luma < 50 || luma > 235) extremeLeft += 1
        }
      }
      if (extremeLeft / boxCount > 0.06) return null
      // Nới 2 px (theo ảnh gốc) để xóa cả răng cưa mờ quanh nét.
      const radius = Math.max(1, Math.round(scale * 2))
      const mask = new Uint8Array(width * height)
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (!seed[y * width + x]) continue
          for (let dy = -radius; dy <= radius; dy += 1) {
            for (let dx = -radius; dx <= radius; dx += 1) {
              const nx = x + dx
              const ny = y + dy
              if (nx >= 0 && ny >= 0 && nx < width && ny < height) mask[ny * width + nx] = 1
            }
          }
        }
      }
      return mask
    })()
    // Đợt 8B: không tách được theo màu thì tách theo độ sáng. Ngưỡng Otsu trên vùng dòng chữ chia điểm
    // tối/sáng; mỗi mảng liền là nét chữ khi nằm trọn trong vùng dòng chữ và không cao quá 1,35 dòng
    // (nét vẽ, vạch tốc độ, viền khung thoại chạy ra ngoài nên bị loại). Chữ đen: mảng tối là chữ; chữ
    // trắng viền đen: viền tối + ruột sáng kín bên trong đều là mảng nhỏ. Phủ < 3 % hoặc > 70 % vùng dòng
    // chữ thì coi như không tách được.
    const glyphMask = strokeMask ? null : (() => {
      const sizes = (lineBoxes ?? []).map((line) => Math.min(line.width, line.height)).filter((value) => value > 0).sort((a, b) => a - b)
      const lineSize = Math.max(4, (sizes.length ? sizes[Math.floor(sizes.length / 2)] : shortSide) * scale)
      const luma = new Float32Array(width * height)
      for (let index = 0; index < width * height; index += 1) {
        luma[index] = 0.299 * pixels[index * 4] + 0.587 * pixels[index * 4 + 1] + 0.114 * pixels[index * 4 + 2]
      }
      // Vùng dòng chữ: từng khung dòng Lens nới 0,35 cỡ dòng (thiếu thì dùng khung chữ). Mảng nào có
      // điểm ra ngoài vùng này là hình vẽ/viền khung nối dài, không phải chữ. Khung OCR gộp thường rộng
      // hơn chữ thật (phần trống dưới lời dẫn), nên không lấy cả khung gộp.
      const grow = lineSize * 0.35
      const lineRects = (lineBoxes?.length ? lineBoxes : [box]).map((line) => ({
        left: toWork(line.x, left) - grow,
        top: toWork(line.y, top) - grow,
        right: toWork(line.x + line.width, left) + grow,
        bottom: toWork(line.y + line.height, top) + grow,
        height: line.height * scale,
      }))
      const allowed = new Uint8Array(width * height)
      let allowedCount = 0
      for (const rect of lineRects) {
        for (let y = Math.max(0, Math.floor(rect.top)); y < Math.min(height, Math.ceil(rect.bottom)); y += 1) {
          for (let x = Math.max(0, Math.floor(rect.left)); x < Math.min(width, Math.ceil(rect.right)); x += 1) {
            if (!allowed[y * width + x]) { allowed[y * width + x] = 1; allowedCount += 1 }
          }
        }
      }
      const histogram = new Float64Array(256)
      let boxCount = 0
      for (let index = 0; index < width * height; index += 1) {
        if (allowed[index]) { histogram[Math.min(255, Math.round(luma[index]))] += 1; boxCount += 1 }
      }
      if (boxCount < 16) return null
      // Otsu: ngưỡng làm phương sai giữa hai nhóm lớn nhất.
      let total = 0
      for (let value = 0; value < 256; value += 1) total += value * histogram[value]
      let weightDark = 0
      let sumDark = 0
      let best = -1
      let threshold = 128
      for (let value = 0; value < 256; value += 1) {
        weightDark += histogram[value]
        if (!weightDark) continue
        const weightLight = boxCount - weightDark
        if (!weightLight) break
        sumDark += value * histogram[value]
        const between = weightDark * weightLight * (sumDark / weightDark - (total - sumDark) / weightLight) ** 2
        if (between > best) { best = between; threshold = value }
      }
      const selected = new Uint8Array(width * height)
      let selectedInBox = 0
      const visited = new Uint8Array(width * height)
      const queue = new Int32Array(width * height)
      for (const dark of [true, false]) {
        visited.fill(0)
        const side = (index: number) => (dark ? luma[index] <= threshold : luma[index] > threshold)
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const start = y * width + x
            if (!allowed[start] || visited[start] || !side(start)) continue
            let head = 0
            let tail = 0
            queue[tail++] = start
            visited[start] = 1
            let minX = x
            let maxX = x
            let minY = y
            let maxY = y
            let escaped = false
            while (head < tail) {
              const index = queue[head++]
              const px = index % width
              const py = (index - px) / width
              if (px < minX) minX = px
              if (px > maxX) maxX = px
              if (py < minY) minY = py
              if (py > maxY) maxY = py
              if (!allowed[index]) escaped = true
              for (const next of [index - 1, index + 1, index - width, index + width]) {
                if (next < 0 || next >= width * height) continue
                const nx = next % width
                if (Math.abs(nx - px) > 1 || visited[next] || !side(next)) continue
                visited[next] = 1
                queue[tail++] = next
              }
            }
            const componentHeight = maxY - minY + 1
            const componentWidth = maxX - minX + 1
            if (escaped || tail < 2 || componentWidth > width * 0.95) continue
            // Tên hoặc tiếng gọi đầu bong bóng có thể in lớn hơn phần thoại.
            // Chỉ dùng cỡ dòng lớn khi toàn bộ nét vẫn nằm trong khung của dòng ấy.
            if (componentHeight > lineSize * 1.35 && !lineRects.some((line) =>
              componentHeight <= line.height * 1.35 &&
              minX >= Math.floor(line.left) && maxX < Math.ceil(line.right) &&
              minY >= Math.floor(line.top) && maxY < Math.ceil(line.bottom))) continue
            for (let item = 0; item < tail; item += 1) {
              const index = queue[item]
              if (selected[index]) continue
              selected[index] = 1
              selectedInBox += 1
            }
          }
        }
      }
      const coverage = selectedInBox / Math.max(1, allowedCount)
      if (coverage < 0.03 || coverage > 0.7) return null
      // Nới theo cỡ chữ để xóa cả răng cưa và viền mỏng quanh nét.
      const radius = Math.max(1, Math.round(lineSize * 0.08))
      const mask = new Uint8Array(width * height)
      for (let y = 0; y < height; y += 1) {
        for (let x = 0; x < width; x += 1) {
          if (!selected[y * width + x]) continue
          for (let dy = -radius; dy <= radius; dy += 1) {
            for (let dx = -radius; dx <= radius; dx += 1) {
              const nx = x + dx
              const ny = y + dy
              if (nx >= 0 && ny >= 0 && nx < width && ny < height) mask[ny * width + nx] = 1
            }
          }
        }
      }
      return mask
    })()
    const eraseMask = strokeMask ?? glyphMask
    if (!eraseMask) return null
    target = eraseMask
    method = strokeMask ? 'color' : 'glyph'
    for (let index = 0; index < width * height; index += 1) {
      rgb[index * 3] = pixels[index * 4]
      rgb[index * 3 + 1] = pixels[index * 4 + 1]
      rgb[index * 3 + 2] = pixels[index * 4 + 2]
      known[index] = target[index] ? 0 : 1
    }
    pyramidFill(rgb, known, width, height)
    for (let index = 0; index < width * height; index += 1) {
      if (!target[index]) continue
      pixels[index * 4] = rgb[index * 3]
      pixels[index * 4 + 1] = rgb[index * 3 + 1]
      pixels[index * 4 + 2] = rgb[index * 3 + 2]
    }
  } else {
    // 2a. Nền phẳng/chuyển màu: chỉ xóa điểm ảnh lệch xa mặt phẳng (nét chữ + viền chữ).
    // Ngưỡng kép (giống tách biên Canny): điểm lệch mạnh khỏi nền trong khung chữ là "hạt giống"
    // nét chữ; điểm lệch nhẹ (viền sáng/bóng quanh chữ) chỉ bị xóa khi dính liền với nét chữ.
    // Nhờ vậy xóa luôn đuôi nét thò ra ngoài khung OCR và viền phát sáng quanh chữ, còn viền bóng
    // thoại hay hình vẽ không dính vào chữ thì giữ nguyên.
    const strongThreshold = Math.max(36, planeStd * 4)
    const weakThreshold = Math.max(14, planeStd * 2.5)
    const inkThreshold = strongThreshold * 1.7
    const candidate = new Uint8Array(width * height) // 1 = răng cưa, 2 = nét, 3 = lõi nét đậm
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4
        let distance = 0
        for (let channel = 0; channel < 3; channel += 1) distance += (pixels[offset + channel] - planeAt(channel, x, y)) ** 2
        distance = Math.sqrt(distance)
        if (distance > inkThreshold) candidate[y * width + x] = 3
        else if (distance > strongThreshold) candidate[y * width + x] = 2
        else if (distance > weakThreshold) candidate[y * width + x] = 1
      }
    }
    const bands = (lineBoxes?.length ? lineBoxes : [box]).map((line) => {
      const x = toWork(line.x, left)
      const y = toWork(line.y, top)
      const lineHeight = Math.max(1, line.height * scale)
      // Đợt 10E: trong bong bóng đã đo, quanh dòng chữ chỉ có nền → nới rộng hơn để bắt chữ cái Lens bỏ sót ở hai đầu.
      const side = Math.min(pad * scale * (bubbleFill ? 0.95 : 0.8), lineHeight * (bubbleFill ? 0.9 : 0.4))
      const vertical = Math.min(pad * scale * 0.8, lineHeight * (bubbleFill ? 0.3 : 0.18))
      return {
        left: x - side,
        top: y - vertical,
        right: x + line.width * scale + side,
        bottom: y + lineHeight + vertical,
        lineHeight,
        inkLeft: x,
        inkRight: x + line.width * scale,
      }
    })
    target = traceGlyphs(candidate, width, height, bands)
    const core = bubbleFill?.core
    if (!target.some((value) => value !== 0) && !core) return null
    method = bubbleFill ? 'bubble' : 'glyph'
    const rgb = new Float32Array(width * height * 3)
    const known = new Uint8Array(width * height)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x
        const near = target[index] !== 0 && candidate[index] !== 0
        known[index] = candidate[index] !== 0 || !isSource(index) ? 0 : 1
        for (let channel = 0; channel < 3; channel += 1) {
          rgb[index * 3 + channel] = near ? planeAt(channel, x, y) : pixels[index * 4 + channel]
        }
      }
    }
    pyramidFill(rgb, known, width, height)
    for (let index = 0; index < width * height; index += 1) {
      // Phần nền đệm chỉ che răng cưa khi thu/phóng, giữ RGB gốc ở các điểm đã khớp nền.
      if (!target[index] || candidate[index] === 0) continue
      for (let channel = 0; channel < 3; channel += 1) pixels[index * 4 + channel] = rgb[index * 3 + channel]
    }
    if (core) {
      for (let index = 0; index < width * height; index += 1) {
        if (!core[index]) continue
        target[index] = 1
        for (let channel = 0; channel < 3; channel += 1) pixels[index * 4 + channel] = bubbleFill.bg[channel]
      }
    }
  }

  // Điểm ngoài mặt nạ phải trong suốt, để miếng vá này không vẽ lại chữ gốc mà miếng vá cạnh đã xóa.
  const feather = Math.max(1, pad * scale * 0.6)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x
      if (!target[index]) {
        pixels[index * 4 + 3] = 0
        continue
      }
      const distances = [
        left > 0 ? x + 0.5 : Infinity,
        top > 0 ? y + 0.5 : Infinity,
        right < imageWidth ? width - x - 0.5 : Infinity,
        bottom < imageHeight ? height - y - 0.5 : Infinity,
      ]
      const edge = Math.min(...distances)
      if (edge < feather) pixels[index * 4 + 3] = Math.round(pixels[index * 4 + 3] * edge / feather)
    }
  }

  // Độ sáng trung bình của khung chữ sau khi xóa (để chọn màu chữ dịch trên nền hình vẽ).
  let lumaSum = 0
  let lumaCount = 0
  for (let y = Math.max(0, Math.floor(boxTop)); y < Math.min(height, Math.ceil(boxBottom)); y += 1) {
    for (let x = Math.max(0, Math.floor(boxLeft)); x < Math.min(width, Math.ceil(boxRight)); x += 1) {
      const offset = (y * width + x) * 4
      lumaSum += 0.299 * pixels[offset] + 0.587 * pixels[offset + 1] + 0.114 * pixels[offset + 2]
      lumaCount += 1
    }
  }
  const luma = lumaCount ? Math.round(lumaSum / lumaCount) : 128

  context.putImageData(imageData, 0, 0)
  // PNG (không nén mất dữ liệu): WebP/JPEG làm lệch màu nhẹ và lộ khung miếng vá.
  const url = canvas.toDataURL('image/png')
  return { url, x: left, y: top, width: regionWidth, height: regionHeight, mode, luma, method }
}
