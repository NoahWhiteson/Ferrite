import type { AssistantToolPart } from "./chatStore";
import { isFileChangeKind } from "./fileEditSummary";

export type FilePreview = {
  name: string;
  path: string;
} & (
  | { kind: "text"; text: string }
  | { kind: "image"; url: string }
  | { kind: "unsupported"; message: string }
);

export type FileViewerSelection =
  | { kind: "picked"; file: FilePreview }
  | { kind: "source"; path: string }
  | {
      kind: "change";
      path: string;
      editDiffIds: readonly (string | null | undefined)[];
      deleted?: boolean;
      created?: boolean;
    };

export function canPreviewTool(tool: AssistantToolPart): boolean {
  return (
    tool.status === "done" &&
    !tool.failed &&
    !!tool.path.trim() &&
    tool.path !== "?" &&
    (tool.kind === "read" || isFileChangeKind(tool.kind))
  );
}

export function fileNameFromPath(path: string): string {
  return path.split(/[/\\]/).pop() || path;
}
