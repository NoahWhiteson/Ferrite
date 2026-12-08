import { classifyAttachmentFileName } from "./attachmentPolicy";
import { clipboardFileDisplayName } from "./composerPasteFiles";
import type { ChatAttachment } from "./chatStore";
import { newMessageId } from "./chatStore";
import { isTauriApp } from "./projectPaths";

export type PendingComposerAttachment = {
  id: string;
  name: string;
  kind: ReturnType<typeof classifyAttachmentFileName>;
  /** Picked from disk — staged on send */
  sourcePath?: string;
  /** Pasted / already written under workspace */
  relativePath?: string;
  sizeBytes?: number;
};

export async function pickComposerAttachments(): Promise<
  PendingComposerAttachment[]
> {
  if (!isTauriApp()) return [];
  const { open } = await import("@tauri-apps/plugin-dialog");
  const picked = await open({
    multiple: true,
    directory: false,
    title: "Attach files",
  });
  if (!picked) return [];
  const paths = Array.isArray(picked) ? picked : [picked];
  return paths.map((sourcePath) => {
    const name = sourcePath.split(/[/\\]/).pop() ?? "file";
    return {
      id: newMessageId(),
      sourcePath,
      name,
      kind: classifyAttachmentFileName(name),
    };
  });
}

export async function pendingAttachmentsFromFiles(
  files: File[],
): Promise<PendingComposerAttachment[]> {
  if (!files.length || !isTauriApp()) return [];
  const { invoke } = await import("@tauri-apps/api/core");
  const out: PendingComposerAttachment[] = [];

  for (let i = 0; i < files.length; i += 1) {
    const file = files[i]!;
    const displayName = clipboardFileDisplayName(file, i);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const staged = await invoke<Staged>("stage_workspace_attachment_bytes", {
      fileName: displayName,
      bytes: Array.from(bytes),
    });
    out.push({
      id: newMessageId(),
      name: staged.fileName,
      kind: classifyAttachmentFileName(staged.fileName),
      relativePath: staged.relativePath,
      sizeBytes: staged.sizeBytes,
    });
  }

  return out;
}

type Staged = {
  relativePath: string;
  fileName: string;
  sizeBytes: number;
};

export async function stagePendingAttachments(
  pending: PendingComposerAttachment[],
): Promise<ChatAttachment[]> {
  if (!pending.length) return [];
  const { invoke } = await import("@tauri-apps/api/core");
  const out: ChatAttachment[] = [];

  for (const p of pending) {
    const staged: Staged = p.relativePath
      ? {
          relativePath: p.relativePath,
          fileName: p.name,
          sizeBytes: p.sizeBytes ?? 0,
        }
      : await invoke<Staged>("stage_workspace_attachment", {
          sourcePath: p.sourcePath ?? "",
        });

    let textExcerpt: string | undefined;
    if (p.kind === "inspect" && /\.pdf$/i.test(p.name)) {
      try {
        textExcerpt = await invoke<string>("workspace_attachment_pdf_text", {
          relativePath: staged.relativePath,
          maxChars: 32_000,
        });
      } catch {
        textExcerpt = "(Could not extract text from this PDF.)";
      }
    }

    out.push({
      id: p.id,
      name: staged.fileName,
      relativePath: staged.relativePath,
      kind: p.kind,
      sizeBytes: staged.sizeBytes,
      textExcerpt,
    });
  }

  return out;
}