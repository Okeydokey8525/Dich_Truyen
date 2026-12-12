// Đợt 6E: đề xuất theo gu đọc. Phần chấm điểm chạy trên máy chủ (/api/mangadex?action=recommend),
// file này chỉ giữ các hằng số và hàm thuần dùng chung, không gọi mạng.

// Thẻ quá phổ biến (gần truyện nào cũng có) nói ít về gu người đọc: giảm trọng số.
export const GENERIC_TAG_IDS = new Set([
  '391b0423-d847-456f-aff0-8b0cfc03066b', // Action
  '4d32cc48-9f00-4cca-9b5a-a839f0764984', // Comedy
  'cdc58593-87dd-415e-bbc0-2ec27bf404cc', // Fantasy
  'b9af3a63-f058-46de-a9a0-e0c13906197a', // Drama
  '423e2eae-a7a2-4a8b-ac03-a8351462d71d', // Romance
  'e5301a23-ebd9-49dd-a0cb-2add944c7fe9', // Slice of Life
  '87cc87cd-a395-47af-b27a-93258283bbc6', // Adventure
])
export const GENERIC_TAG_FACTOR = 0.55

export type Seed = { id: string; weight: number }

// Trọng số một truyện trong tủ: theo dõi > đọc gần đây > đọc nhiều chương; đọc càng lâu trước càng nhẹ.
export function seedWeight({ followed, lastReadAt, chaptersRead, now }: { followed: boolean; lastReadAt?: number; chaptersRead: number; now: number }) {
  let weight = followed ? 3 : 0
  if (lastReadAt) {
    const days = Math.max(0, (now - lastReadAt) / 86_400_000)
    weight += 2 * Math.pow(0.5, days / 30) // nửa trọng số sau 30 ngày
  }
  weight += Math.min(2, chaptersRead / 10)
  return Math.round(weight * 100) / 100
}

// "id:2.5,id:1" ⇄ danh sách hạt giống (bỏ mã không phải MangaDex, ví dụ truyện Rawkuma).
export const encodeSeeds = (seeds: Seed[]) => seeds.map((seed) => `${seed.id}:${seed.weight}`).join(',')
export const decodeSeeds = (value: string): Seed[] =>
  value.split(',').map((part) => {
    const [id, weight] = part.split(':')
    return { id, weight: Number.parseFloat(weight) }
  }).filter((seed) => /^[0-9a-f-]{36}$/i.test(seed.id) && Number.isFinite(seed.weight) && seed.weight > 0)

// Chấm điểm một truyện ứng viên: tổng trọng số gu của các thẻ nó có (chuẩn hóa về 0–1),
// cộng chút cho cùng nước gốc và độ phổ biến (thứ hạng theo lượt theo dõi trong kết quả MangaDex).
export function scoreCandidate(
  candidate: { tagIds: string[]; originalLanguage?: string | null; popularityRank: number; poolSize: number },
  taste: Map<string, number>,
  tasteTotal: number,
  favouriteLanguage: string | null,
) {
  let tagScore = 0
  for (const tagId of candidate.tagIds) tagScore += taste.get(tagId) ?? 0
  const tagPart = tasteTotal > 0 ? tagScore / tasteTotal : 0
  const languagePart = favouriteLanguage && candidate.originalLanguage === favouriteLanguage ? 0.08 : 0
  const popularityPart = candidate.poolSize > 1 ? 0.12 * (1 - candidate.popularityRank / (candidate.poolSize - 1)) : 0
  return tagPart + languagePart + popularityPart
}

// Hai truyện giống nhau bao nhiêu (Jaccard trên thẻ): dùng để tránh đề xuất 5 truyện na ná nhau.
export function tagSimilarity(a: string[], b: string[]) {
  if (a.length === 0 || b.length === 0) return 0
  const setB = new Set(b)
  let shared = 0
  for (const tag of a) if (setB.has(tag)) shared += 1
  return shared / (a.length + b.length - shared)
}
