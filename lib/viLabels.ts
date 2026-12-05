// Chữ tiếng Việt cho dữ liệu lấy từ MangaDex/Rawkuma (đợt 5A): tên ngôn ngữ, thể loại, trạng thái.
// Không có trong bảng thì giữ nguyên chữ gốc, không đoán.

const LANGUAGE_OVERRIDES: Record<string, string> = {
  'ja-ro': 'Tiếng Nhật (phiên âm)',
  'ko-ro': 'Tiếng Hàn (phiên âm)',
  'zh-ro': 'Tiếng Trung (phiên âm)',
  'zh-hk': 'Tiếng Trung (Hồng Kông)',
  'es-la': 'Tiếng Tây Ban Nha (Mỹ Latinh)',
  'pt-br': 'Tiếng Bồ Đào Nha (Brazil)',
}

let languageNames: Intl.DisplayNames | null | undefined

// "en" → "Tiếng Anh", "pt-br" → "Tiếng Bồ Đào Nha (Brazil)". Mã lạ thì trả lại mã viết hoa.
export function languageName(code?: string | null): string {
  if (!code) return ''
  const normalized = code.trim().toLowerCase()
  if (LANGUAGE_OVERRIDES[normalized]) return LANGUAGE_OVERRIDES[normalized]
  if (languageNames === undefined) {
    try {
      languageNames = new Intl.DisplayNames(['vi'], { type: 'language' })
    } catch {
      languageNames = null
    }
  }
  try {
    const name = languageNames?.of(normalized)
    if (name && name.toLowerCase() !== normalized) return name.charAt(0).toUpperCase() + name.slice(1)
  } catch {
    // Mã không hợp lệ theo BCP 47: dùng mã gốc.
  }
  return normalized.toUpperCase()
}

const STATUS: Record<string, string> = {
  ongoing: 'Đang ra',
  completed: 'Hoàn thành',
  hiatus: 'Tạm ngưng',
  cancelled: 'Đã hủy',
}

export const statusName = (status?: string | null) =>
  status ? STATUS[status.trim().toLowerCase()] ?? status : 'Không rõ trạng thái'

// Tên thể loại MangaDex (tiếng Anh) → tiếng Việt. Thể loại Rawkuma trùng tên cũng dùng được.
const TAGS: Record<string, string> = {
  '4-koma': '4 khung (4-Koma)',
  action: 'Hành động',
  adaptation: 'Chuyển thể',
  adventure: 'Phiêu lưu',
  aliens: 'Người ngoài hành tinh',
  animals: 'Động vật',
  anthology: 'Tuyển tập',
  'award winning': 'Đoạt giải',
  "boys' love": 'Đam mỹ (BL)',
  comedy: 'Hài hước',
  cooking: 'Nấu ăn',
  crime: 'Tội phạm',
  crossdressing: 'Giả trang khác giới',
  delinquents: 'Côn đồ',
  demons: 'Ác quỷ',
  doujinshi: 'Doujinshi',
  drama: 'Chính kịch',
  'fan colored': 'Fan tô màu',
  fantasy: 'Kỳ ảo',
  'full color': 'Màu toàn bộ',
  genderswap: 'Chuyển giới',
  ghosts: 'Ma',
  "girls' love": 'Bách hợp (GL)',
  gore: 'Máu me',
  gyaru: 'Gyaru',
  harem: 'Harem',
  historical: 'Lịch sử',
  horror: 'Kinh dị',
  incest: 'Loạn luân',
  isekai: 'Isekai (dị giới)',
  'long strip': 'Truyện cuộn dọc',
  'mafia': 'Mafia',
  magic: 'Phép thuật',
  'magical girls': 'Cô gái phép thuật',
  'martial arts': 'Võ thuật',
  mecha: 'Robot (Mecha)',
  medical: 'Y khoa',
  military: 'Quân đội',
  'monster girls': 'Thiếu nữ quái vật',
  monsters: 'Quái vật',
  music: 'Âm nhạc',
  mystery: 'Bí ẩn',
  ninja: 'Ninja',
  'office workers': 'Dân văn phòng',
  'official colored': 'Tô màu chính thức',
  oneshot: 'Oneshot',
  philosophical: 'Triết lý',
  police: 'Cảnh sát',
  'post-apocalyptic': 'Hậu tận thế',
  psychological: 'Tâm lý',
  reincarnation: 'Chuyển sinh',
  'reverse harem': 'Harem ngược',
  romance: 'Lãng mạn',
  samurai: 'Samurai',
  'school life': 'Học đường',
  'sci-fi': 'Khoa học viễn tưởng',
  'self-published': 'Tự xuất bản',
  'sexual violence': 'Bạo lực tình dục',
  'slice of life': 'Đời thường',
  sports: 'Thể thao',
  superhero: 'Siêu anh hùng',
  supernatural: 'Siêu nhiên',
  survival: 'Sinh tồn',
  thriller: 'Giật gân',
  'time travel': 'Du hành thời gian',
  'traditional games': 'Trò chơi truyền thống',
  tragedy: 'Bi kịch',
  vampires: 'Ma cà rồng',
  'video games': 'Trò chơi điện tử',
  villainess: 'Nữ phản diện',
  'virtual reality': 'Thực tế ảo',
  'web comic': 'Truyện mạng',
  wuxia: 'Võ hiệp',
  zombies: 'Xác sống',
}

export const tagName = (tag: string) => TAGS[tag.trim().toLowerCase()] ?? tag

// Bỏ ký hiệu markdown của mô tả MangaDex để hiện thành một đoạn chữ ngắn (thẻ, gợi ý tìm kiếm).
export function plainDescription(text?: string | null): string {
  if (!text) return ''
  return text
    .replace(/\[([^\]]*)\]\(https?:\/\/(?:[^()\s]|\([^()\s]*\))+\)/g, '$1')
    .replace(/[<>]/g, '')
    .replace(/\*\*|__|(?<!\w)[*_](?!\s)|(?<!\s)[*_](?!\w)/g, '')
    .replace(/^\s*-{3,}\s*$/gm, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// "8 phút trước", "3 giờ trước"… (dùng cho nhãn giờ trên ảnh bìa và lịch sử đọc).
export function timeAgo(time: number | string | null | undefined): string {
  const value = typeof time === 'string' ? Date.parse(time) : time
  if (!value || Number.isNaN(value)) return ''
  const minutes = Math.round((Date.now() - value) / 60000)
  if (minutes < 1) return 'vừa xong'
  if (minutes < 60) return `${minutes} phút trước`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} giờ trước`
  const days = Math.round(hours / 24)
  return days < 30 ? `${days} ngày trước` : new Date(value).toLocaleDateString('vi-VN')
}
