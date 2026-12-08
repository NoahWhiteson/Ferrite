/** Extract files from a clipboard paste (files list + file items). */
export function filesFromClipboardEvent(
  data: DataTransfer | null,
): File[] {
  if (!data) return [];
  const fromList = Array.from(data.files ?? []);
  if (fromList.length > 0) return fromList;

  const out: File[] = [];
  for (const item of Array.from(data.items ?? [])) {
    if (item.kind !== "file") continue;
    const file = item.getAsFile();
    if (file) out.push(file);
  }
  return out;
}

function extensionFromMime(mime: string): string | null {
  const m = mime.toLowerCase();
  if (m === "image/png") return "png";
  if (m === "image/jpeg") return "jpg";
  if (m === "image/gif") return "gif";
  if (m === "image/webp") return "webp";
  if (m === "application/pdf") return "pdf";
  if (m === "video/mp4") return "mp4";
  return null;
}

export function clipboardFileDisplayName(file: File, index: number): string {
  const raw = file.name?.trim();
  if (raw && raw !== "image.png" && raw !== "blob") return raw;
  const ext = extensionFromMime(file.type) ?? "bin";
  return `pasted-${Date.now()}-${index}.${ext}`;
}