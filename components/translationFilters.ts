// Lọc các vùng chữ không nên phủ bản dịch lên: logo/tên truyện, credit nhóm dịch,
// chữ OCR đọc nhầm. Phủ ô lên những vùng này chỉ che mất hình mà không giúp người đọc.

// Ngôn ngữ viết bằng chữ không phải Latin. Trong chương các ngôn ngữ này, một vùng chỉ có
// chữ Latin gần như luôn là logo, credit, tên web hoặc chữ OCR đọc nhầm từ hình vẽ.
const NON_LATIN_SOURCES = new Set([
  'ja', 'jpn', 'manga_vert', 'ko', 'kor', 'zh', 'zh-CN', 'zh-TW', 'zh-HK', 'zh-hk', 'chi_sim', 'chi_tra',
  'ka', 'he', 'iw', 'th', 'ru', 'uk', 'bg', 'sr', 'mk', 'be', 'kk', 'mn', 'el', 'ar', 'fa', 'ur',
  'hi', 'bn', 'ta', 'te', 'mr', 'gu', 'kn', 'ml', 'pa', 'my', 'km', 'lo', 'am', 'hy',
])

const hasLetters = (text: string) => /\p{L}/u.test(text)
const isLatinOnly = (text: string) =>
  hasLetters(text) && [...text].every((char) => !/\p{L}/u.test(char) || /\p{Script=Latin}/u.test(char))

/** Vùng chỉ có chữ Latin nằm trong chương viết bằng chữ khác → không dịch, không phủ ô. */
export const isLatinTextInNonLatinChapter = (text: string, sourceLanguage?: string) =>
  Boolean(sourceLanguage && NON_LATIN_SOURCES.has(sourceLanguage) && isLatinOnly(text))

// Bỏ dấu, chỉ giữ chữ cái/số viết thường để so "khung chữ" của hai chuỗi.
const skeleton = (text: string) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

const levenshtein = (a: string, b: string) => {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    previous = current
  }
  return previous[b.length]
}

const VIETNAMESE_MARKS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/iu

/**
 * Bản dịch không dịch gì cả: giữ nguyên văn ("Manraku.ge" → "Manraku.ge") hoặc chỉ phiên âm
 * ("Tamamy Smint Alammaba" → "Tamami Samina El Mba"). Khi đó không phủ ô để giữ chữ gốc.
 */
export const isUntranslated = (sourceText: string, translatedText: string, targetLanguage: string) => {
  const source = skeleton(sourceText)
  const translated = skeleton(translatedText)
  if (!source || !translated) return true
  if (source === translated) return true
  // Câu tiếng Việt thật gần như luôn có dấu; phiên âm tên riêng thì không.
  if (targetLanguage.startsWith('vi') && VIETNAMESE_MARKS.test(translatedText)) return false
  if (Math.min(source.length, translated.length) < 4) return false
  const similarity = 1 - levenshtein(source, translated) / Math.max(source.length, translated.length)
  return similarity >= 0.6
}
