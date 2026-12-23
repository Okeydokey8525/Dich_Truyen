// Đợt 11C: "Đang thịnh hành" theo mức TĂNG lượt theo dõi, không theo tổng lượt theo dõi.
// Mỗi ngày (UTC) lưu một ảnh chụp số theo dõi của nhóm ứng viên vào Redis (fl:v1:<ngày>, giữ 8 ngày).
// Điểm = số theo dõi tăng mỗi ngày kể từ ảnh chụp cũ nhất còn trong 1–3 ngày qua, chia (tuổi truyện tính
// theo ngày + 2)^0,5 để truyện mới đang lên được ưu tiên vừa phải mà truyện lâu năm tăng mạnh vẫn có chỗ.
// Chưa có ảnh chụp đủ cũ (ngày đầu, hoặc không có Redis) thì trả null để nơi gọi dùng cách xếp cũ.
import { getMany, runPipeline } from "@/lib/sharedStore";

export type FollowSnapshot = { at: number; follows: Record<string, number> };

const DAY = 24 * 60 * 60 * 1000;
const SNAPSHOT_TTL_SECONDS = 8 * 24 * 60 * 60;
const dayKey = (time: number) => `fl:v1:${new Date(time).toISOString().slice(0, 10)}`;

/** Ảnh chụp các ngày gần đây (mới → cũ). Không có Redis thì mảng rỗng. */
export async function readSnapshots(now: number, days = 4): Promise<FollowSnapshot[]> {
  const keys = Array.from({ length: days }, (_, index) => dayKey(now - index * DAY));
  const values = await getMany(keys);
  return (values ?? []).flatMap((value) => {
    if (!value) return [];
    try {
      const parsed = JSON.parse(value) as FollowSnapshot;
      return typeof parsed?.at === "number" && parsed.follows ? [parsed] : [];
    } catch {
      return [];
    }
  });
}

/** Ghi ảnh chụp hôm nay nếu chưa có (SET NX: nhiều máy chủ cùng gọi chỉ một bản được giữ). */
export async function saveSnapshotOnce(now: number, follows: Record<string, number>) {
  await runPipeline([["SET", dayKey(now), JSON.stringify({ at: now, follows }), "EX", SNAPSHOT_TTL_SECONDS, "NX"]]);
}

/** Ảnh chụp làm mốc: cũ ít nhất 20 giờ, chọn cái cũ nhất trong vòng 3 ngày. */
export function pickBaseline(snapshots: FollowSnapshot[], now: number): FollowSnapshot | null {
  const usable = snapshots.filter((snapshot) => now - snapshot.at >= 20 * 60 * 60 * 1000 && now - snapshot.at <= 3.5 * DAY);
  return usable.sort((a, b) => a.at - b.at)[0] ?? null;
}

export function trendingScore(input: { followsNow: number; followsBefore: number; elapsedMs: number; createdAt: string | null; now: number }) {
  const gained = input.followsNow - input.followsBefore;
  if (gained <= 0 || input.elapsedMs <= 0) return 0;
  const perDay = gained / (input.elapsedMs / DAY);
  const created = input.createdAt ? Date.parse(input.createdAt) : NaN;
  const ageDays = Number.isFinite(created) ? Math.max(0, (input.now - created) / DAY) : 365;
  return perDay / Math.sqrt(ageDays + 2);
}
