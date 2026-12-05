// Kho dùng chung (Upstash Redis qua REST) cho bộ nhớ dịch và cache trang (đợt 4).
// Không cần thư viện: gọi thẳng endpoint /pipeline bằng fetch.
// Thiếu biến môi trường hoặc kho lỗi/chậm thì mọi hàm trả null, web chạy như chưa có kho.

type RedisCommand = Array<string | number>;
type PipelineItem = { result?: unknown; error?: string };

// Tích hợp Upstash trên Vercel Marketplace gắn KV_REST_API_*; tạo kho trực tiếp ở Upstash thì là UPSTASH_REDIS_REST_*.
const restUrl = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const restToken = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";

const TIMEOUT_MS = 1500;
// Kho lỗi liên tục thì nghỉ một lúc, không để mỗi request phải chờ hết thời gian chờ.
const COOLDOWN_MS = 60_000;
let disabledUntil = 0;

export function isSharedStoreEnabled() {
  return Boolean(restUrl() && restToken());
}

export async function runPipeline(commands: RedisCommand[]): Promise<PipelineItem[] | null> {
  if (commands.length === 0 || !isSharedStoreEnabled() || Date.now() < disabledUntil) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${restUrl().replace(/\/$/, "")}/pipeline`, {
      method: "POST",
      headers: { Authorization: `Bearer ${restToken()}`, "Content-Type": "application/json" },
      body: JSON.stringify(commands),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const items = (await response.json()) as PipelineItem[];
    if (!Array.isArray(items) || items.length !== commands.length) throw new Error("phản hồi pipeline không hợp lệ");
    return items;
  } catch (error) {
    disabledUntil = Date.now() + COOLDOWN_MS;
    console.warn("[shared-store] kho dùng chung lỗi, tạm bỏ qua 60 s:", error instanceof Error ? error.message : error);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// Đọc nhiều khóa một lần (MGET). Trả mảng cùng độ dài, khóa thiếu là null; kho không dùng được thì trả null.
export async function getMany(keys: string[]): Promise<Array<string | null> | null> {
  if (keys.length === 0) return [];
  const items = await runPipeline([["MGET", ...keys]]);
  const values = items?.[0]?.result;
  if (!Array.isArray(values)) return null;
  return values.map((value) => (typeof value === "string" ? value : null));
}

// Ghi nhiều khóa có hạn dùng (giây). onlyIfMissing = giữ bản ghi đầu tiên, không ghi đè.
export async function setMany(
  entries: Array<{ key: string; value: string }>,
  ttlSeconds: number,
  onlyIfMissing = false,
) {
  if (entries.length === 0) return false;
  const commands = entries.map(({ key, value }): RedisCommand =>
    onlyIfMissing ? ["SET", key, value, "EX", ttlSeconds, "NX"] : ["SET", key, value, "EX", ttlSeconds]);
  const items = await runPipeline(commands);
  // SET ... NX trả null khi khóa đã có: chỉ báo "đã lưu" khi mọi lệnh trả OK.
  return items !== null && items.every((item) => item.result === "OK");
}
