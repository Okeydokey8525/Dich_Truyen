export type UploadedImage = {
  id: string
  url: string
}

export type TranslationOverlay = {
  id: string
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
  // Miếng vá đã xóa nét chữ gốc (ảnh nhỏ, tọa độ theo ảnh gốc), đặt dưới chữ dịch.
  patch?: { url: string; x: number; y: number; width: number; height: number; mode?: 'flat' | 'gradient' | 'complex' }
  textBox?: SelectionRect
  textBoxes?: SelectionRect[]
  // Đợt 5H: hình chữ nhật lớn nhất bên trong bong bóng thoại chứa chữ (tọa độ ảnh gốc), tính trên
  // trình duyệt; có thì chế độ cuộn dọc xếp chữ dịch vào đây. Không lưu vào cache dùng chung.
  bubbleBox?: SelectionRect
}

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
