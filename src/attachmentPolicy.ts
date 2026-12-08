export type AttachmentKind = "inspect" | "reference";

const IMAGE_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const PDF_RE = /\.pdf$/i;

export function classifyAttachmentFileName(name: string): AttachmentKind {
  const base = name.trim().toLowerCase();
  if (IMAGE_RE.test(base) || PDF_RE.test(base)) return "inspect";
  return "reference";
}

export function isImageAttachmentName(name: string): boolean {
  return IMAGE_RE.test(name.trim());
}