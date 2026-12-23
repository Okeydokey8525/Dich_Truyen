import type { SelectionRect } from '@/components/types'

// Đợt 5I-1: chỉ dịch lời thoại. Nhận ra vùng chữ không phải thoại để không dịch, không phủ ô:
// - quảng cáo / credit: tên web, "read on …", tên nhóm dịch;
// - chữ vẽ (hiệu ứng) bằng chữ Nhật/Hàn/Trung còn sót trong chương tiếng Anh/Việt;
// - từ tượng thanh (ドン, 쾅, 轰, BOOM…) khi không nằm trên nền phẳng như trong bong bóng
//   hoặc khi chữ to hơn hẳn chữ thoại;
// - chữ ngắn, rất to, nằm trên hình vẽ;
// - (đợt 8C) dòng hướng dẫn đọc ("READ RIGHT TO LEFT"), tiếng cười/thán từ một chữ ngoài bong bóng
//   ("HEH HEH", "YEH", "HMM"), tên truyện/tên chương to ở đầu trang, chữ Latin đè trên hình ở trang bìa.
// Nguyên tắc an toàn: chữ nằm trên nền phẳng với cỡ chữ bình thường (trong bong bóng, ô lời
// dẫn) thì không bỏ, trừ quảng cáo.

export type NonDialogueReason = 'quang-cao' | 'chu-ve-khac-ngon-ngu' | 'tuong-thanh' | 'chu-to-tren-hinh' | 'tieu-de' | 'trang-bia'

export type SegmentLike = {
  text: string
  box: SelectionRect
  textBoxes?: SelectionRect[]
  bubbleDetected?: boolean
}

const AD_PATTERN = new RegExp([
  // "FLAMECOMICS.COM", "FLAME COMICS .COM"; đuôi ngắn phải dính liền để không bắt nhầm ". To the…"
  String.raw`\.\s*(?:com|net|org)\b`,
  String.raw`[\p{L}\p{N}]\.(?:io|to|gg|me|co|cc|xyz|site|online|club|info|vn|top)\b`,
  String.raw`\b(?:https?|www)\b`,
  String.raw`\b(?:discord|patreon|ko-?fi|paypal)\b`,
  String.raw`\b(?:scanlations?|translated\s+by)\b`,
  String.raw`\b(?:translator|typesetter|proofreader|cleaner|redrawer|editor|raw\s+provider|quality\s+checker)s?\s*[:：]`,
  String.raw`^\s*(?:TL|TS|PR|QC|CL|RD|ED|RAW)\s*[:：]`,
  // Đợt 10E: ghi chú của nhóm dịch ("TL/N:", "T/N:", "TL note:", "Translator's note:").
  String.raw`^\W*(?:t\s*\/?\s*l\s*\/?\s*n|t\s*\/\s*n|tl\s*note|translator'?s?\s+notes?)\b\s*[:：.-]`,
  // Trang credit: dòng chỉ có tên vai trò ("TRANSLATOR", "CLEANER/REDRAWER", "RAWS", "Staff").
  String.raw`^\s*(?:(?:proofreaders?|translators?|cleaners?|redrawers?|typesetters?|editors?|quality\s+checkers?|raws?|staff|scanlation\s+staff)\s*[\/&,|]?\s*)+$`,
  String.raw`\b(?:art|story|adapted|illustrated)\s+by\b`,
  // Tiêu đề chương: "CHAPTER 255", "EPISODE 42.", "PART-3".
  String.raw`^\s*(?:chapter|episode|ep\.?|part|vol\.?|volume|season)\s*[-:.]?\s*\d+`,
  // Đợt 8C: dòng bản quyền cuối trang ("© …", "All rights reserved").
  String.raw`\ball\s+rights\s+reserved\b|©|\(c\)\s*\d{4}`,
  // Đợt 8C: dòng hướng dẫn đọc của truyện Nhật/4 khung.
  String.raw`^\W*(?:read(?:ing)?|this\s+(?:manga|comic|book)\s+reads)\s+(?:from\s+)?(?:right\s+to\s+left|left\s+to\s+right|top\s+to\s+bottom)\W*$`,
].join('|'), 'iu')

const CREDIT_ROLES = [
  /^translat(?:ion|ors?)(?: staff)?$/iu,
  /^typesett(?:ing|ers?)(?: staff)?$/iu,
  /^clean(?:ing|ers?)(?: staff)?$/iu,
  /^proofread(?:ing|ers?)?(?: staff)?$/iu,
  /^redraw(?:ing|ers?)?(?: staff)?$/iu,
  /^edit(?:ing|ors?)(?: staff)?$/iu,
]
const CREDIT_GROUP = /^[\p{L}\p{N}][\p{L}\p{N} ._’'-]{1,32}\s+(?:scans|scanlations?)$/iu
const CREDIT_SUPPORT = /^(?:(?:patreon|discord|ko-?fi)\b|(?:you can )?support us\b)/iu
const REPRINT = /重\s*版|再\s*版|増\s*刷/u
const BOOK_PROMOTION = /原\s*作|小\s*説|シ\s*リ\s*ー\s*ズ|刊\s*行|連\s*続|[0-9０-９]\s*巻/u
const normalizeLabel = (text: string) => text.normalize('NFKC').replace(/\s+/gu, ' ').trim()

const FINAL_BOSS_SKILLS = new Set(['magna flame hexa blast', 'hexa flame magna explosion'])

export function isPreservedSkillName(text: string, series: string | null): boolean {
  return series === '424128bc-63a6-4d23-900b-f3eca5be8f8d' &&
    FINAL_BOSS_SKILLS.has(normalizeLabel(text.replace(/[:：]/gu, ' ')).replace(/[!！.。…]+$/u, '').trim().toLowerCase())
}

// Đợt 10E: tên truyện (MangaDex title + altTitles) theo mã truyện, để giữ nguyên dòng tên truyện in trên trang.
const seriesTitleWords = new Map<string, string[][]>()
const titleWords = (text: string) => text.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1)
// Nhóm dịch hay tự dịch lại tên truyện ("The second round of adventurer life begins after conquering the last boss"
// thay cho "Second Adventurer Life After Defeating the Final Boss"): so thêm theo từ mang nghĩa, bỏ đuôi số nhiều.
const TITLE_STOPWORDS = new Set(['the', 'of', 'and', 'in', 'to', 'me', 'my', 'with', 'for', 'on', 'at', 'is', 'are', 'an', 'no', 'ni', 'wa', 'ga', 'wo', 'de'])
const contentWords = (text: string) => titleWords(text.replace(/['’]s\b/giu, ''))
  .filter((word) => word.length > 2 && !TITLE_STOPWORDS.has(word))
  .map((word) => word.length > 4 ? word.replace(/(?:es|s)$/u, '') : word)
const seriesTitleVocabulary = new Map<string, Set<string>>()

export function rememberSeriesTitles(series: string, titles: string[]) {
  if (!series) return
  const variants = titles.flatMap((title) => [title, ...title.split(/\s*[:：]\s*|\s+[-–]\s+/u)])
    .map(titleWords).filter((words) => words.length >= 3)
  seriesTitleWords.set(series, variants)
  seriesTitleVocabulary.set(series, new Set(titles.flatMap(contentWords)))
}

// Trang đầu thường được quét trước khi API chi tiết (chậm, kèm danh sách chương) trả tên truyện về.
const pendingTitles = new Map<string, Promise<unknown>>()
export function trackSeriesTitles(series: string, job: Promise<unknown>) {
  if (series) pendingTitles.set(series, job)
}
/** Chờ tên truyện tối đa `timeout` ms (đã có hoặc không có yêu cầu nào thì trả về ngay). */
export async function waitForSeriesTitles(series: string | null | undefined, timeout = 2500) {
  const job = series && !seriesTitleWords.has(series) ? pendingTitles.get(series) : undefined
  if (!job) return
  await Promise.race([job.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, timeout))])
}

/** Dòng chữ gần như trùng tên truyện (≥ 80 % số từ nằm trong một tên, và phủ ≥ 60 % tên đó). */
export function isSeriesTitleText(text: string, series: string | null): boolean {
  const variants = series ? seriesTitleWords.get(series) : undefined
  if (!variants?.length) return false
  const words = titleWords(text)
  if (words.length < 3) return false
  if (variants.some((title) => {
    const set = new Set(title)
    const hits = words.filter((word) => set.has(word)).length
    return hits / words.length >= 0.8 && hits / title.length >= 0.6
  })) return true
  // Tên dịch lại: ≥ 5 từ mang nghĩa có trong các tên truyện và chiếm ≥ 60 % số từ mang nghĩa của dòng.
  const vocabulary = series ? seriesTitleVocabulary.get(series) : undefined
  const content = contentWords(text)
  if (!vocabulary || content.length < 5) return false
  const hits = content.filter((word) => vocabulary.has(word)).length
  return hits >= 5 && hits / content.length >= 0.6
}

export function isCreditLabel(text: string): boolean {
  const label = normalizeLabel(text)
  return CREDIT_GROUP.test(label) || CREDIT_ROLES.some((role) => role.test(label)) ||
    CREDIT_SUPPORT.test(label) || /^staff$/iu.test(label)
}

export function isBookPromotionLabel(text: string): boolean {
  const label = normalizeLabel(text).replace(/\s/gu, '')
  return /^(?:大?好評発売中[!！]*|連続重版[!！]*|原作小説第?[0-9~～–-]+巻|定価[/：:].+)$/u.test(label)
}

const JA_SFX = [
  'ドン', 'ドド', 'ゴゴ', 'ゴゴゴ', 'ゴォ', 'ゴッ', 'ガッ', 'ガン', 'ガタ', 'ガシャ', 'ガチャ', 'ガラ', 'バン', 'バキ', 'バシ', 'バタ', 'バサ',
  'ドキ', 'ドクン', 'ドサ', 'ドカ', 'ドガ', 'ズン', 'ズド', 'ズズ', 'ザッ', 'ザワ', 'ザァ', 'シーン', 'シュ', 'スッ', 'スタ', 'ススッ',
  'ピタ', 'ピク', 'ビク', 'ビシ', 'ピッ', 'ピピ', 'ブン', 'ブル', 'フワ', 'ヒュ', 'パン', 'パチ', 'パシ', 'パタ', 'ポン', 'ポロ', 'ペコ',
  'カッ', 'カチ', 'カラ', 'キィ', 'キン', 'ギュ', 'ギリ', 'グッ', 'グイ', 'グシャ', 'ゴク', 'コツ', 'コト', 'ゾク', 'ゾワ', 'ダッ', 'ダダ',
  'チラ', 'ツン', 'トン', 'ドタ', 'ニコ', 'ニヤ', 'ハッ', 'ビュ', 'ボン', 'ボッ', 'ムカ', 'メキ', 'モグ', 'ワア', 'ワイワイ', 'ジー', 'ジロ',
  'どきどき', 'ぎゅ', 'ぱち', 'ふわ', 'ぞく', 'ずき', 'じー', 'ばっ', 'ぴく', 'びく', 'ころ', 'すっ',
]
const KO_SFX = [
  '쾅', '쿵', '퍽', '탁', '툭', '팍', '펑', '휙', '휘익', '슥', '스윽', '쓱', '척', '착', '딱', '똑', '뚝', '텅', '쨍', '쨍그랑', '와장창',
  '콰앙', '콰광', '쿠궁', '쿠웅', '쾅쾅', '두근', '덜컥', '철컥', '찰칵', '딸깍', '부스럭', '바스락', '꿀꺽', '움찔', '흠칫', '번쩍', '반짝',
  '드르륵', '털썩', '끄덕', '스르륵', '사락', '슈욱', '슉', '휭', '파앗', '파박', '우르르', '쏴아', '주르륵', '덥석', '벌떡', '꽉', '움켜',
  '띵', '띠링', '삐빅', '부웅', '쿨럭', '콜록', '쪽', '쭉', '휴우',
]
const ZH_SFX = [
  '轰', '轟', '砰', '嘭', '咚', '啪', '唰', '嗖', '哗', '嘩', '噗', '咔', '嗡', '叮', '咻', '呼', '嘶', '咕', '噔', '嗒', '咣', '哐', '铛',
  '轰隆', '咕噜', '扑通', '哐当', '滴答', '咔嚓', '噼啪', '哗啦', '嘀嗒', '沙沙', '呼呼', '咚咚', '砰砰', '嘎吱', '吱呀', '扑哧', '噌',
]
const EN_SFX = [
  'boom', 'bang', 'crash', 'thud', 'thump', 'whoosh', 'swish', 'swoosh', 'click', 'clack', 'clang', 'clank', 'krak', 'bam', 'pow', 'wham',
  'slam', 'rumble', 'doki', 'badump', 'badum', 'gulp', 'fwoosh', 'shing', 'zoom', 'snap', 'crack', 'creak', 'splash', 'ding', 'dong', 'beep',
  'knock', 'tap', 'shuffle', 'rustle', 'grip', 'grab', 'squeeze', 'stomp', 'step', 'flinch', 'twitch', 'glare', 'stare', 'gasp', 'pant',
  'huff', 'sniff', 'sob', 'shudder', 'tremble', 'flash', 'flicker', 'sparkle', 'shine', 'glow', 'whirr', 'vroom', 'buzz', 'hiss', 'pop',
  'slide', 'crackle', 'rattle', 'clatter', 'thud', 'whump', 'fwip', 'shff', 'tmp', 'tap', 'shake', 'wobble', 'blush', 'nod', 'turn', 'rush', 'dash', 'jolt', 'sway', 'thwack', 'smack', 'slap', 'punch', 'kick', 'zap', 'crunch', 'munch', 'chomp', 'slurp', 'drip', 'plop', 'thunk', 'clink', 'jingle',
]

// Tiếng cười, thán từ một chữ: chỉ bỏ khi nằm trên hình (ngoài bong bóng); trong bong bóng vẫn là lời thoại.
const EN_INTERJECTIONS = [
  'heh', 'hehe', 'hah', 'haha', 'hoho', 'hihi', 'huhu', 'yeh', 'yeah', 'yep', 'hmm', 'hm', 'hmph', 'huh', 'ugh', 'ah', 'aah', 'eh', 'oh',
  'ooh', 'uh', 'um', 'umm', 'tsk', 'pfft', 'phew', 'whew', 'wow', 'eek', 'kya', 'kyaa', 'gasp', 'sigh', 'tch', 'heheh', 'gehehe', 'kukuku', 'fufu',
]

const kanaOnly = (text: string) => /^[\p{Script=Katakana}\p{Script=Hiragana}ー〜]+$/u.test(text)
const hangulOnly = (text: string) => /^\p{Script=Hangul}+$/u.test(text)
const hanOnly = (text: string) => /^\p{Script=Han}+$/u.test(text)
const cjkOnly = (text: string) => /^[\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}\p{Script=Han}ー〜]+$/u.test(text)

// Bỏ dấu câu, khoảng trắng, chữ nhỏ っッァィゥェォ và dấu kéo dài: "ドンッ！！" → "ドン".
const compact = (text: string) =>
  text.normalize('NFKC').replace(/[^\p{L}\p{N}]/gu, '').replace(/[っッァィゥェォャュョぁぃぅぇぉゃゅょー〜]/gu, '')

/** Chuỗi là một đơn vị lặp lại ≥ 2 lần: "ドキドキ", "두근두근", "哈哈哈", "HAHAHA". */
const isRepetition = (text: string) => /^(.{1,3})\1+$/u.test(text)

const startsWithAny = (text: string, words: string[]) => words.some((word) => text.startsWith(compact(word)))

/** Từ tượng thanh theo từ điển hoặc mẫu lặp; trả về độ mạnh 0 (không) / 1 (yếu) / 2 (chắc). */
export function onomatopoeiaStrength(rawText: string): 0 | 1 | 2 {
  const text = compact(rawText)
  if (!text) return 0
  if (kanaOnly(text) && text.length <= 8) {
    if (startsWithAny(text, JA_SFX) || isRepetition(text)) return 2
    // Katakana ngắn có っ/ッ hoặc ー ở cuối ("バァン", "ガッ") hay gặp ở hiệu ứng, nhưng tên riêng cũng vậy.
    return /[ッっー]$/u.test(rawText.trim().replace(/[!?！？…。、.]+$/u, '')) && text.length <= 4 ? 1 : 0
  }
  if (hangulOnly(text) && text.length <= 6) {
    if (startsWithAny(text, KO_SFX) || isRepetition(text)) return 2
    return 0
  }
  if (hanOnly(text) && text.length <= 4) {
    if (startsWithAny(text, ZH_SFX) || isRepetition(text)) return 2
    return 0
  }
  const latin = text.toLowerCase()
  if (/^\p{Script=Latin}+$/u.test(latin) && latin.length <= 14 && !/\s\S+\s/u.test(rawText.trim())) {
    // Bỏ chữ kéo dài: "WHOOOSH" → "whosh" để tra từ điển; "FWOOOSH", "VRRRR" là dấu hiệu chắc.
    const squeezed = latin.replace(/(.)\1{2,}/gu, '$1$1')
    if (EN_SFX.some((word) => squeezed === word || squeezed.replace(/(.)\1/gu, '$1') === word)) return 2
    if (/(.)\1{2,}/u.test(latin) && !/[aeiou]{3,}h?$/u.test(latin.replace(/(.)\1+/gu, '$1'))) return 1
    if (isRepetition(latin) && latin.length >= 4) return 1
    // "YEH", "HMM", "HEH HEH": thán từ, từng chữ đều trong danh sách.
    const words = rawText.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)
    const squeeze = (word: string) => word.replace(/(.)\1{2,}/gu, '$1$1')
    // Có dấu hỏi ("HUH...?") là câu hỏi lại trong lời thoại → giữ.
    if (!/[?？]/u.test(rawText) && words.length && words.length <= 3 && words.every((word) => EN_INTERJECTIONS.includes(word) || EN_INTERJECTIONS.includes(squeeze(word)) || EN_INTERJECTIONS.includes(word.replace(/(.)\1+/gu, '$1')))) return 1
  }
  return 0
}

export type PageScript = 'latin' | 'hangul' | 'han' | 'japanese' | null

/** Hệ chữ chiếm ≥ 70 % chữ cái trên trang (tiếng Anh/Việt, Hàn, Trung, Nhật); không rõ thì null. */
export function dominantScript(texts: string[]): PageScript {
  let latin = 0
  let hangul = 0
  let han = 0
  let kana = 0
  let total = 0
  for (const text of texts) {
    for (const char of text) {
      if (!/\p{L}/u.test(char)) continue
      total += 1
      if (/\p{Script=Latin}/u.test(char)) latin += 1
      else if (/\p{Script=Hangul}/u.test(char)) hangul += 1
      else if (/\p{Script=Han}/u.test(char)) han += 1
      else if (/[\p{Script=Katakana}\p{Script=Hiragana}]/u.test(char)) kana += 1
    }
  }
  if (total < 20) return null
  if (latin >= total * 0.7) return 'latin'
  if (hangul >= total * 0.7) return 'hangul'
  if (kana + han >= total * 0.7 && kana >= total * 0.15) return 'japanese'
  if (han >= total * 0.7) return 'han'
  return null
}

// Chữ in sẵn của nền tảng đăng truyện (watermark), không phải lời thoại.
const WATERMARK_PATTERN = /(?:原创漫画|有妖气|腾讯动漫|快看漫画|哔哩哔哩漫画|bilibili|네이버\s*웹툰|카카오\s*페이지|레진코믹스)/iu

/**
 * Vùng chữ khác hệ chữ của trang: chữ Nhật/Hàn/Trung trong chương tiếng Anh/Việt, chữ Nhật/Trung
 * trong chương tiếng Hàn, chữ Hàn trong chương tiếng Trung/Nhật → chữ vẽ (hiệu ứng, bìa) còn sót.
 */
const isForeignArtText = (compacted: string, page: PageScript) => {
  const letters = compacted.replace(/\p{N}/gu, '')
  if (!letters || !cjkOnly(letters)) return false
  const hasHangul = /\p{Script=Hangul}/u.test(letters)
  if (page === 'latin') return true
  if (page === 'hangul') return !hasHangul
  if (page === 'han' || page === 'japanese') return hasHangul && hangulOnly(letters)
  return false
}

const median = (values: number[]) => {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

/** Độ dày một dòng chữ (cạnh ngắn của khung từng dòng), dùng để biết chữ to bất thường. */
const lineThickness = (segment: SegmentLike) =>
  median((segment.textBoxes?.length ? segment.textBoxes : [segment.box]).map((box) => Math.min(box.width, box.height)))

/**
 * Tỉ lệ điểm ảnh trên dải viền ngay quanh khung chữ có màu gần với màu trung vị: gần 1 là nền
 * phẳng (trong bong bóng, ô lời dẫn, khoảng trắng), thấp là chữ vẽ đè lên hình.
 */
export function ringUniformity(source: CanvasImageSource, box: SelectionRect, imageWidth: number, imageHeight: number): number | null {
  const pad = Math.max(4, Math.round(Math.min(box.width, box.height) * 0.12))
  const left = Math.max(0, Math.floor(box.x - pad))
  const top = Math.max(0, Math.floor(box.y - pad))
  const right = Math.min(imageWidth, Math.ceil(box.x + box.width + pad))
  const bottom = Math.min(imageHeight, Math.ceil(box.y + box.height + pad))
  const regionWidth = right - left
  const regionHeight = bottom - top
  if (regionWidth < 4 || regionHeight < 4) return null
  const scale = Math.min(1, 64 / Math.max(regionWidth, regionHeight))
  const width = Math.max(4, Math.round(regionWidth * scale))
  const height = Math.max(4, Math.round(regionHeight * scale))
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
    return null
  }
  const innerLeft = (box.x - left) * scale
  const innerTop = (box.y - top) * scale
  const innerRight = (box.x + box.width - left) * scale
  const innerBottom = (box.y + box.height - top) * scale
  const ring: number[] = []
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (x >= innerLeft && x < innerRight && y >= innerTop && y < innerBottom) continue
      ring.push((y * width + x) * 4)
    }
  }
  if (ring.length < 16) return null
  const channelMedian = (channel: number) => median(ring.map((offset) => pixels[offset + channel]))
  const red = channelMedian(0)
  const green = channelMedian(1)
  const blue = channelMedian(2)
  const close = ring.filter((offset) =>
    Math.abs(pixels[offset] - red) + Math.abs(pixels[offset + 1] - green) + Math.abs(pixels[offset + 2] - blue) < 60).length
  return close / ring.length
}

/** Nhận diện từ dòng Lens gốc để dấu hiệu ghi công không mất khi gộp dòng hoặc lọc Latin. */
export function classifyPageArtwork(
  lines: SegmentLike[], source: CanvasImageSource, width: number, height: number,
): { skip: 'ghi-cong' | 'quang-cao' | null; hasCreditBlock: boolean; hasReprintLayout: boolean } {
  const normalized = lines.map((line) => ({ ...line, text: normalizeLabel(line.text) }))
  const roles = normalized.flatMap((line) => {
    const role = CREDIT_ROLES.findIndex((pattern) => pattern.test(line.text))
    return role < 0 ? [] : [{ ...line, role }]
  })
  const hasGroup = normalized.some(({ text, box }) =>
    box.y < height * 0.35 && box.width > width * 0.12 && CREDIT_GROUP.test(text))
  const hasCreditBlock = roles.some((anchor) => {
    const aligned = roles.filter(({ box }) => Math.abs(box.x - anchor.box.x) <= width * 0.1)
    const distinctRoles = new Set(aligned.map(({ role }) => role)).size
    const rows = aligned.map(({ box }) => box.y)
    return (hasGroup ? distinctRoles >= 2 : distinctRoles >= 3) &&
      Math.max(...rows) - Math.min(...rows) >= height * 0.1
  })

  const cjk = normalized.filter(({ text }) => {
    const letters = text.replace(/[^\p{L}]/gu, '')
    return letters.length >= 3 && cjkOnly(letters)
  })
  const cjkText = cjk.map(({ text }) => text).join(' ')
  const verticalCjk = cjk.filter(({ box }) => box.height > box.width * 1.4)
  const hasReprintLayout = cjk.length >= 3 && cjk.length >= normalized.length * 0.6 &&
    REPRINT.test(cjkText) && BOOK_PROMOTION.test(cjkText) &&
    verticalCjk.length >= 2
  const context = { hasCreditBlock, hasReprintLayout }
  if (!hasCreditBlock && !hasReprintLayout) return { ...context, skip: null }

  const hasDialogue = normalized.some(({ text, box }) => {
    if (isCreditLabel(text) || AD_PATTERN.test(text) || (hasReprintLayout && isBookPromotionLabel(text))) return false
    const letters = text.replace(/[^\p{L}]/gu, '')
    const sentence = /[!?！？。…]$/u.test(text) && letters.length >= 5
    const horizontalPhrase = box.width > box.height * 2 && text.split(/\s+/u).length >= 4
    const verticalPhrase = hasReprintLayout && box.height > box.width * 1.4 && letters.length >= 6 && cjkOnly(letters)
    return (sentence || horizontalPhrase || verticalPhrase) && (ringUniformity(source, box, width, height) ?? 0) >= 0.9
  })
  if (hasDialogue) return { ...context, skip: null }
  if (hasCreditBlock) return { ...context, skip: 'ghi-cong' }

  const samples = verticalCjk.sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height).slice(0, 12)
  const overArt = samples.filter(({ box }) => {
    const uniformity = ringUniformity(source, box, width, height)
    return uniformity !== null && uniformity < 0.85
  }).length
  return { ...context, skip: overArt >= Math.ceil(samples.length * 0.7) ? 'quang-cao' : null }
}

export type NonDialogueContext = {
  source: CanvasImageSource | null
  imageWidth: number
  imageHeight: number
  pageScript: PageScript
  /** Độ dày dòng trung vị của các vùng chữ trên trang (chữ thoại thường). */
  typicalThickness: number
  /** Đợt 8C: trang có tên truyện chữ Nhật/Hàn/Trung rất to (tổng ≥ 5 chữ có dòng dày > 6 % bề rộng) → trang bìa. */
  coverPage?: boolean
}

// Đợt 12C: trang bìa chương kiểu bản dịch tiếng Anh: có dòng "CHAPTER 1" và dòng ghi công tác giả
// ("ORIGINAL STORY BY …", "CHARACTER DESIGN BY …"). Cần đủ cả hai dấu hiệu để không nhận nhầm trang thoại.
const CHAPTER_HEADING = /^\W*(?:chapter|ch\.|episode|ep\.)\s*\d+(?:\.\d+)?\W*$|^第\s*[0-9０-９一二三四五六七八九十百]+\s*[話话章]$|^제\s*\d+\s*화$/iu
const AUTHOR_CREDIT = /\b(?:original\s+(?:story|work|author)|story|art(?:work)?|illustrat(?:ion|ed)|character\s+design(?:s|er)?|manga|written|drawn)\s+by\b|原作|作画|漫画|キャラクター(?:デザイン|原案)|원작|그림|글/iu
export function isChapterCoverPage(texts: string[]): boolean {
  return texts.some((text) => CHAPTER_HEADING.test(text.trim())) && texts.some((text) => AUTHOR_CREDIT.test(text))
}

/** Bối cảnh chung cho cả trang: trang chữ Latin hay không, cỡ chữ thoại thường. */
export function buildNonDialogueContext(segments: SegmentLike[], source: CanvasImageSource | null, imageWidth: number, imageHeight: number): NonDialogueContext {
  const pageScript = dominantScript(segments.map((segment) => segment.text))
  return {
    source,
    imageWidth,
    imageHeight,
    pageScript,
    typicalThickness: median(segments.map(lineThickness)),
    // Tên truyện có thể bị Lens tách thành nhiều đoạn ngắn ("ドゥーフの", "最強拳力") → cộng dồn số chữ.
    coverPage: imageWidth > 0 && (segments.reduce((sum, segment) => {
      const letters = compact(segment.text).replace(/\p{N}/gu, '')
      return isForeignArtText(letters, pageScript) && lineThickness(segment) > imageWidth * 0.06 ? sum + letters.length : sum
    }, 0) >= 5 || isChapterCoverPage(segments.map((segment) => segment.text))),
  }
}

export type NonDialogueExplain = { strength?: number; big?: boolean; thickness?: number; uniformity?: number | null }

/** Vùng chữ không phải lời thoại → lý do; lời thoại → null. `explain` (tùy chọn) nhận số đo để gỡ lỗi. */
export function classifyNonDialogue(segment: SegmentLike, context: NonDialogueContext, explain?: NonDialogueExplain): NonDialogueReason | null {
  const text = segment.text.trim()
  if (text.length <= 160 && AD_PATTERN.test(text)) return 'quang-cao'

  const letters = compact(text)
  if (WATERMARK_PATTERN.test(text)) return 'quang-cao'
  if (isForeignArtText(letters, context.pageScript)) return 'chu-ve-khac-ngon-ngu'
  if (segment.bubbleDetected) return null

  const strength = onomatopoeiaStrength(text)
  const thickness = lineThickness(segment)
  const big = context.imageWidth > 0 && (
    thickness > context.imageWidth * 0.06 ||
    (context.typicalThickness > 0 && thickness > context.typicalThickness * 1.8 && thickness > context.imageWidth * 0.035)
  )
  // Chữ to nhưng ngắn: một từ Latin ≤ 8 chữ cái ("SLIDE", "CREAK") hoặc ≤ 4 chữ Nhật/Hàn/Trung.
  const shortWord = cjkOnly(letters) ? letters.length <= 4 : !/\s/u.test(text.replace(/[^\p{L}\s]/gu, '').trim()) && letters.length <= 8
  if (explain) Object.assign(explain, { strength, big, thickness })
  // Đợt 8C: tên truyện/tên chương: chữ to bất thường, ≤ 6 từ, không có ! ?, nằm ở 15 % trên cùng của trang.
  const wordCount = text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length
  const centerY = segment.box.y + segment.box.height / 2
  if (big && wordCount <= 6 && !/[!?！？]/u.test(text) && context.imageHeight > 0 && centerY < context.imageHeight * 0.15) return 'tieu-de'
  const onCover = Boolean(context.coverPage) && /\p{Script=Latin}/u.test(letters)
  if (strength === 0 && !(big && shortWord) && !onCover) return null

  const uniformity = context.source
    ? ringUniformity(context.source, segment.box, context.imageWidth, context.imageHeight)
    : null
  if (explain) explain.uniformity = uniformity
  const plainBackground = uniformity !== null && uniformity >= 0.85
  if (strength === 2 && (!plainBackground || big)) return 'tuong-thanh'
  if (strength === 1 && !plainBackground) return 'tuong-thanh'
  if (strength === 0 && big && shortWord && !plainBackground) return 'chu-to-tren-hinh'
  // Trang bìa: chữ Latin đè lên hình (tên truyện tiếng Anh, câu giới thiệu xoay dọc mà Lens trả về khung
  // nằm ngang). Chữ trên nền phẳng (ô lời dẫn, khoảng trắng) vẫn giữ.
  if (onCover && !plainBackground) return 'trang-bia'
  return null
}
