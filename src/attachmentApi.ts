import { isImageAttachmentName } from "./attachmentPolicy";
import type { ApiChatMessage, ApiUserContent, ApiUserContentPart } from "./modelApi";
import type { ChatMessage, ChatUserMessage } from "./chatStore";
import { isTauriApp } from "./projectPaths";
import { ADE_SYSTEM_PROMPT } from "./adeSystemPrompt";

const IMAGE_MAX_BYTES = 4 * 1024 * 1024;

async function userMessageToApiContent(
  msg: ChatUserMessage,
  opts: { isLastUser: boolean; cleanTextOverride?: string },
): Promise<ApiUserContent> {
  const baseText = (opts.cleanTextOverride ?? msg.content).trim();
  const attachments = msg.attachments ?? [];
  if (attachments.length === 0) {
    return baseText || "(empty message)";
  }

  const lines: string[] = [];
  if (baseText) lines.push(baseText);
  if (lines.length) lines.push("");
  lines.push("## Attachments");

  const imageParts: ApiUserContentPart[] = [];

  for (const att of attachments) {
    if (att.kind === "reference") {
      lines.push(
        `- **${att.name}** (reference-only): \`${att.relativePath}\` — copy, move, or wire into the project with workspace file tools; do not read or analyze file contents.`,
      );
      continue;
    }

    if (/\.pdf$/i.test(att.name)) {
      lines.push(`- **${att.name}** (PDF): \`${att.relativePath}\``);
      lines.push("");
      lines.push("<pdf-content>");
      lines.push(att.textExcerpt?.trim() || "(no text extracted)");
      lines.push("</pdf-content>");
      continue;
    }

    if (isImageAttachmentName(att.name)) {
      lines.push(`- **${att.name}** (image): \`${att.relativePath}\``);
      if (opts.isLastUser && isTauriApp()) {
        try {
          const { invoke } = await import("@tauri-apps/api/core");
          const dataUrl = await invoke<string>(
            "workspace_attachment_image_data_url",
            {
              relativePath: att.relativePath,
              maxBytes: IMAGE_MAX_BYTES,
            },
          );
          imageParts.push({
            type: "image_url",
            image_url: { url: dataUrl },
          });
        } catch (err) {
          const note =
            err instanceof Error ? err.message : "could not inline image";
          lines.push(`  (inline failed: ${note})`);
        }
      }
      continue;
    }
  }

  const textBlock = lines.join("\n");
  if (imageParts.length === 0) return textBlock;

  const parts: ApiUserContentPart[] = [
    { type: "text", text: textBlock },
    ...imageParts,
  ];
  return parts;
}

export async function uiMessagesToApi(
  thread: ChatMessage[],
  opts?: { systemSuffix?: string; lastUserCleanText?: string },
): Promise<ApiChatMessage[]> {
  let system = ADE_SYSTEM_PROMPT;
  if (opts?.systemSuffix) {
    system += opts.systemSuffix;
  }
  const api: ApiChatMessage[] = [{ role: "system", content: system }];

  for (let i = 0; i < thread.length; i += 1) {
    const msg = thread[i]!;
    if (msg.role === "user") {
      const isLastUser = !thread.slice(i + 1).some((m) => m.role === "user");
      const content = await userMessageToApiContent(msg, {
        isLastUser,
        cleanTextOverride:
          isLastUser && opts?.lastUserCleanText
            ? opts.lastUserCleanText
            : undefined,
      });
      api.push({ role: "user", content });
      continue;
    }
    const text = msg.parts
      .filter((p) => p.type === "text")
      .map((p) => p.content)
      .join("\n\n")
      .trim();
    if (text) api.push({ role: "assistant", content: text });
  }

  return api;
}