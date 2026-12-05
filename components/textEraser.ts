import type { SelectionRect } from '@/components/types'

// Xóa nét chữ gốc quanh một vùng chữ, trả về một "miếng vá" (ảnh nhỏ) đặt đè lên đúng chỗ đó.
// Cây phân loại nền (đo trên dải viền quanh khung chữ, nơi gần như chỉ có nền):
// - phẳng / chuyển màu: khớp một mặt phẳng màu (a + b·x + c·y cho từng kênh) → điểm ảnh lệch
//   xa mặt phẳng là nét chữ → nới mask 1 px → tô bằng màu của mặt phẳng; phần nền giữ nguyên.
// - phức tạp (hình vẽ, chấm tram, hiệu ứng): tô cả khung chữ bằng cách lan màu từ xung quanh
//   vào (kim tự tháp thu nhỏ + làm mịn), giống inpainting Telea nhưng nhẹ, chạy ngay trên trình duyệt.

export type ErasePatch = {
  url: string
  x: number
  y: number
  width: number
  height: number
  mode: 'flat' | 'gradient' | 'complex'
}

const MAX_WORK_SIZE = 360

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
  const inMask = (x: number, y: number) => x >= maskLeft && x < maskRight && y >= maskTop && y < maskBottom

  // Đuôi nét chữ chỉ được lần ra ngoài khung một đoạn ngắn, để không lan theo viền bóng thoại.
  const tailLimit = Math.max(3, shortSide * 0.25) * scale
  const nearMask = (x: number, y: number) =>
    Math.max(maskLeft - x, x - (maskRight - 1), maskTop - y, y - (maskBottom - 1), 0) <= tailLimit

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
  const means = [0, 1, 2].map((channel) => ring.reduce((sum, index) => sum + channelValue(index, channel), 0) / ring.length)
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
  const flatStd = Math.sqrt(ring.reduce((sum, index) => sum + colorDistance(index, (channel) => means[channel]) ** 2, 0) / (ring.length * 3))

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
  let planes: Plane[] = robustPlanes
  let planeStd = planeFit.std
  if (flatFit.fraction >= 0.75 && flatFit.std < 10) {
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
  const isSource = (index: number) => !dominantBackground || colorDistance(index, (channel) => median[channel]) < 45

  if (mode === 'complex') {
    // 2b. Nền phức tạp: tô lại cả vùng khung chữ bằng màu lan từ xung quanh.
    const rgb = new Float32Array(width * height * 3)
    const known = new Uint8Array(width * height)
    // Đuôi nét chữ thò ra ngoài khung: điểm khác hẳn màu nền trung bình, dính liền với điểm
    // như vậy bên trong khung, cũng được xóa (nới thêm 1–2 px).
    const farFromBackground = (index: number) => {
      let distance = 0
      for (let channel = 0; channel < 3; channel += 1) distance += (pixels[index * 4 + channel] - median[channel]) ** 2
      return Math.sqrt(distance) > Math.max(60, flatStd * 2)
    }
    const tail = new Uint8Array(width * height)
    const stack: number[] = []
    for (let y = maskTop; y < maskBottom; y += 1) {
      for (let x = maskLeft; x < maskRight; x += 1) {
        const index = y * width + x
        if (farFromBackground(index)) { tail[index] = 1; stack.push(index) }
      }
    }
    while (stack.length) {
      const index = stack.pop() as number
      const x = index % width
      const y = (index - x) / width
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const next = ny * width + nx
          if (!tail[next] && !inMask(nx, ny) && nearMask(nx, ny) && farFromBackground(next)) { tail[next] = 1; stack.push(next) }
        }
      }
    }
    const tailRadius = Math.max(1, Math.round(scale * 2))
    const target = new Uint8Array(width * height)
    for (let index = 0; index < width * height; index += 1) {
      rgb[index * 3] = pixels[index * 4]
      rgb[index * 3 + 1] = pixels[index * 4 + 1]
      rgb[index * 3 + 2] = pixels[index * 4 + 2]
      const x = index % width
      const y = (index - x) / width
      let erase = inMask(x, y)
      for (let dy = -tailRadius; dy <= tailRadius && !erase; dy += 1) {
        for (let dx = -tailRadius; dx <= tailRadius; dx += 1) {
          const nx = x + dx
          const ny = y + dy
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && tail[ny * width + nx]) { erase = true; break }
        }
      }
      target[index] = erase ? 1 : 0
      known[index] = erase || !isSource(index) ? 0 : 1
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
    const candidate = new Uint8Array(width * height) // 1 = lệch nhẹ, 2 = lệch mạnh
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = (y * width + x) * 4
        let distance = 0
        for (let channel = 0; channel < 3; channel += 1) distance += (pixels[offset + channel] - planeAt(channel, x, y)) ** 2
        distance = Math.sqrt(distance)
        if (distance > strongThreshold) candidate[y * width + x] = 2
        else if (distance > weakThreshold) candidate[y * width + x] = 1
      }
    }
    const textMask = new Uint8Array(width * height)
    const stack: number[] = []
    for (let y = maskTop; y < maskBottom; y += 1) {
      for (let x = maskLeft; x < maskRight; x += 1) {
        const index = y * width + x
        if (candidate[index] === 2 && !textMask[index]) { textMask[index] = 1; stack.push(index) }
      }
    }
    while (stack.length) {
      const index = stack.pop() as number
      const x = index % width
      const y = (index - x) / width
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = x + dx
          const ny = y + dy
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const next = ny * width + nx
          if (candidate[next] && !textMask[next] && nearMask(nx, ny)) { textMask[next] = 1; stack.push(next) }
        }
      }
    }
    // Nới mask để xóa luôn phần răng cưa mờ quanh nét chữ, rồi tô bằng màu lan từ nền ngay
    // sát bên (bám được cả nền quầng sáng/chuyển màu tròn mà mặt phẳng màu không khớp hết).
    // Bán kính theo cỡ chữ: chữ to thường có viền/bóng dày hơn.
    const radius = Math.max(1, Math.round(scale * Math.max(2, shortSide * 0.1)))
    const rgb = new Float32Array(width * height * 3)
    const known = new Uint8Array(width * height)
    const target = new Uint8Array(width * height)
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x
        let near = false
        for (let dy = -radius; dy <= radius && !near; dy += 1) {
          for (let dx = -radius; dx <= radius; dx += 1) {
            const nx = x + dx
            const ny = y + dy
            if (nx >= 0 && ny >= 0 && nx < width && ny < height && textMask[ny * width + nx] === 1) { near = true; break }
          }
        }
        target[index] = near ? 1 : 0
        known[index] = near || !isSource(index) ? 0 : 1
        for (let channel = 0; channel < 3; channel += 1) {
          rgb[index * 3 + channel] = near ? planeAt(channel, x, y) : pixels[index * 4 + channel]
        }
      }
    }
    pyramidFill(rgb, known, width, height)
    for (let index = 0; index < width * height; index += 1) {
      if (!target[index]) continue
      for (let channel = 0; channel < 3; channel += 1) pixels[index * 4 + channel] = rgb[index * 3 + channel]
    }
  }

  // Mép miếng vá mờ dần về trong suốt: phần mép vốn là ảnh gốc, nên nếu trình duyệt đặt lệch
  // nửa điểm ảnh thì vẫn không lộ đường khung. Mép ảnh trang thì giữ nguyên độ đậm.
  const feather = Math.max(1, pad * scale * 0.6)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const distances = [
        left > 0 ? x + 0.5 : Infinity,
        top > 0 ? y + 0.5 : Infinity,
        right < imageWidth ? width - x - 0.5 : Infinity,
        bottom < imageHeight ? height - y - 0.5 : Infinity,
      ]
      const edge = Math.min(...distances)
      if (edge < feather) pixels[(y * width + x) * 4 + 3] = Math.round(255 * (edge / feather))
    }
  }

  context.putImageData(imageData, 0, 0)
  // PNG (không nén mất dữ liệu): WebP/JPEG làm lệch màu nhẹ và lộ khung miếng vá.
  const url = canvas.toDataURL('image/png')
  return { url, x: left, y: top, width: regionWidth, height: regionHeight, mode }
}
