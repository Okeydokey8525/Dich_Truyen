export type UploadedImage = {
  id: string
  url: string
}

export type TranslationOverlay = {
  id: string
  /** Đợt 12B: các phần tách từ cùng một câu (khung bậc thang, 10F) dùng chung một cỡ chữ. */
  splitGroup?: string
  x: number
  y: number
  width: number
  height: number
  ocrText: string
  sentenceText: string
  translatedText: string
  bubbleDetected?: boolean
  bubblePoints?: Array<{ x: number; y: number }>
  opaqueBackground?: boolean
  backgroundTone?: 'light' | 'dark'
  // Màu nền lấy quanh vùng chữ và màu chữ tương phản (đợt 2); thiếu thì dùng nền trắng, chữ đen.
  fillColor?: string
  textColor?: string
  // Tự dịch Lens giữ nền trong suốt ngay cả khi không phân biệt được nét chữ gốc.
  transparentBackground?: boolean
  // Miếng vá đã xóa nét chữ gốc (ảnh nhỏ, tọa độ theo ảnh gốc), đặt dưới chữ dịch.
  // `luma`: độ sáng trung bình (0–255) của khung chữ sau khi xóa, để chọn chữ trắng viền đen hay ngược lại
  // khi nền là hình vẽ (đợt 5I-2).
  patch?: { url: string; x: number; y: number; width: number; height: number; mode?: 'flat' | 'gradient' | 'complex'; luma?: number }
  textBox?: SelectionRect
  textBoxes?: SelectionRect[]
  // Đợt 5H: hình chữ nhật lớn nhất bên trong bong bóng thoại chứa chữ (tọa độ ảnh gốc), tính trên
  // trình duyệt; có thì chế độ cuộn dọc xếp chữ dịch vào đây. Không lưu vào cache dùng chung.
  bubbleBox?: SelectionRect & { shape?: BubbleShape }
  // Đợt 8D: cỡ chữ gốc (px ảnh gốc, cạnh ngắn trung vị của dòng Lens) và độ dày nét / chiều cao dòng,
  // đo trên trình duyệt (components/sourceTextStyle.ts); không lưu vào cache dùng chung.
  sourceStyle?: { fontSize: number; stroke: number }
}

// Đợt 5H-2: bề rộng thật của bong bóng ở từng hàng (tọa độ ảnh gốc), quanh cột tâm khung chữ:
// hàng i nằm ở y = top + i × rowHeight, chạy từ left[i] tới right[i].
// `open`: hình chạm mép vùng tìm hoặc mép ảnh theo chiều dọc (bong bóng bị cắt giữa hai ảnh của truyện
// cuộn dọc) → tâm hình không phải tâm bong bóng, xếp chữ quanh tâm khung chữ gốc (đợt 5I-2).
export type BubbleShape = { top: number; rowHeight: number; left: number[]; right: number[]; open?: boolean }

export type SelectionRect = {
  x: number
  y: number
  width: number
  height: number
}

export type OCRLine = {
  text: string
  bbox?: {
    x0: number
    y0: number
    x1: number
    y1: number
  }
}

export type OCRAttempt = {
  label: string
  psm: string
  canvasType: 'raw' | 'processed' | 'grayscale'
}

export type OCRCandidate = {
  cleanedText: string
  textForTranslation: string
  confidence: number
  score: number
  label: string
  scriptRatio: number
  languageFamily: string
}

export type InkBounds = {
  x: number
  y: number
  width: number
  height: number
}

export type GoogleTranslateResponse = [
  Array<[string, ...unknown[]]>,
  ...unknown[],
]
