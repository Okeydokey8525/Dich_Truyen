const KDT_SERIES = "424128bc-63a6-4d23-900b-f3eca5be8f8d";
const KDT_CHAPTER_ONE_PAGE_23 = "41cb4c0f1664948942622ae91b6540f7/23-dd846f8110de0683134834f1485d04ae1b128ce01d7600d6989e563bbc273626.jpg";

export type DialogueRole = { speaker: string; listener: string; self: string; address: string };
export type DialoguePosition = { x: number; y: number }; // Tâm khung OCR theo tỉ lệ chiều rộng/cao ảnh gốc.

// Vai được ghi theo vị trí bong bóng đã đối chiếu với tranh, độc lập với câu OCR.
export function resolveDialogueRole(series: string | undefined, page: string | null, position?: DialoguePosition): DialogueRole | undefined {
  if (series !== KDT_SERIES || !page || !position) return;
  if (page.replace(/^md:(?:data|data-saver)\//, "") === KDT_CHAPTER_ONE_PAGE_23 &&
      position.x >= 0.11 && position.x <= 0.23 && position.y >= 0.08 && position.y <= 0.18) {
    return { speaker: "Might's teammate who is trying to heal him", listener: "Might", self: "tôi", address: "cậu" };
  }
}

export const normalizeSeriesId = (value: unknown) =>
  typeof value === "string" && /^[\w-]{1,64}$/.test(value) ? value.toLowerCase() : undefined;

// Tăng phiên bản khi thay đổi lời thoại hoặc thuật ngữ đã duyệt của truyện.
export const seriesDialogueVersion = (series?: string) => series === KDT_SERIES ? "2" : "0";
export const seriesDialogueNames = (series?: string) => series === KDT_SERIES ? ["Might"] : [];

export function seriesDialogueHints(lines: string[], series: string | undefined, target: string) {
  if (series !== KDT_SERIES || target !== "vi") return [];
  const hints: string[] = [];
  if (lines.some((line) => /['"‘“]occupation['"’”]/i.test(line))) {
    hints.push('“Occupation” is a character class in this story. Translate it as “nghề nghiệp”, keeping the quotation marks when present.');
  }
  return hints;
}

export function punctuateVocative(text: string, role?: DialogueRole) {
  if (!role) return text;
  const name = role.listener;
  const tail = text.slice(name.length);
  return text.slice(0, name.length).toLowerCase() === name.toLowerCase() && /^\s+you\b/i.test(tail)
    ? `${name},${tail}`
    : text;
}

export function splitVocative(text: string, role?: DialogueRole, names: string[] = []) {
  const line = punctuateVocative(text, role);
  const name = role?.listener;
  if (name && line.slice(0, name.length).toLowerCase() === name.toLowerCase() && /^[,!.…]/.test(line.slice(name.length))) {
    return { prefix: name + (line[name.length] === "," ? "!" : line[name.length]), clause: line.slice(name.length + 1).trimStart(), suffix: "" };
  }
  const ending = line.match(/,\s*([\p{L}][\p{L}'’-]*)([.!?…]*)$/u);
  const listener = ending && names.find((candidate) => candidate.toLowerCase() === ending[1].toLowerCase());
  return ending && listener
    ? { prefix: "", clause: line.slice(0, ending.index), suffix: `, ${listener}${ending[2]}` }
    : { prefix: "", clause: line, suffix: "" };
}

export function restoreVocative(text: string, { prefix, suffix }: ReturnType<typeof splitVocative>) {
  if (!text) return text;
  if (prefix) return `${prefix} ${text[0].toUpperCase()}${text.slice(1)}`;
  if (suffix) {
    const punctuation = text.match(/[.!?…]+$/)?.[0] ?? "";
    return text.slice(0, text.length - punctuation.length) + suffix + (/[.!?…]$/.test(suffix) ? "" : punctuation);
  }
  return text;
}

export function applyDialogueAddress(text: string, sourceText: string, role?: DialogueRole) {
  if (!role) return text;
  const name = role.listener;
  // Chỉ chỉnh đại từ ngôi hai ở đầu câu nói trực tiếp. Giữ các cụm như “bạn thân” và lời dẫn trích.
  const sourceClause = splitVocative(sourceText, role).clause.trim();
  if (!/^you\s+(?!(?:all|both|guys|people|two|three)\b)\p{L}/iu.test(sourceClause)) return text;
  const startsWithName = text.slice(0, name.length).toLowerCase() === name.toLowerCase() && /^[,!.…]/.test(text.slice(name.length));
  const prefix = startsWithName ? text.slice(0, name.length + 1) : "";
  const clause = text.slice(prefix.length);
  return prefix + clause.replace(/^(\s*)(bạn|anh|chị|em|cậu|cô|ông|bà)(?=\s|[.!?,…]|$)(?!\s+(?:bè|thân|cũ|trai|gái|học|đời|cùng|tốt|mới)(?!\p{L}))/iu,
    (_, space: string, pronoun: string) => space + (pronoun[0] === pronoun[0].toUpperCase()
      ? role.address[0].toUpperCase() + role.address.slice(1)
      : role.address));
}

export function normalizeDialogueQuotes(text: string) {
  // Chỉ sửa bên trong cặp dấu. Dấu nháy trong tên hoặc dạng rút gọn đứng nguyên.
  return text
    .replace(/“\s*([^“”\n]*?\S)\s*”|"\s*([^"\n]*?\S)\s*"/gu, (_, curly, straight) => `“${curly ?? straight}”`)
    .split(/(“[^“”\n]*”)/u).map((part, index) => part.replace(
      /(?<![\p{L}\p{N}])(?:‘\s*([^‘’\n]*?\S)\s*’|'\s*([^'\n]*?\S)\s*')(?![\p{L}\p{N}])/gu,
      (_, curly, straight) => index % 2 ? `‘${curly ?? straight}’` : `“${curly ?? straight}”`,
    )).join("");
}
