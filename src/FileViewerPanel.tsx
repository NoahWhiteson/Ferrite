import { invoke } from "@tauri-apps/api/core";
import { Cancel01Icon, File01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import hljs from "highlight.js/lib/common";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import { useEffect, useMemo, useState } from "react";
import { fileNameFromPath, type FilePreview, type FileViewerSelection } from "./fileViewer";
import "./FileViewerPanel.css";

hljs.registerLanguage("dockerfile", dockerfile);

const MAX_RENDERED_LINES = 8_000;
const LANGUAGE_ALIASES: Record<string, string> = {
  h: "cpp",
  jsx: "javascript",
  tsx: "typescript",
  mjs: "javascript",
  cjs: "javascript",
  mts: "typescript",
  cts: "typescript",
  mdx: "markdown",
  svg: "xml",
  vue: "xml",
  svelte: "xml",
  jsonc: "json",
  dockerfile: "dockerfile",
  makefile: "makefile",
};

function codeLanguage(name: string): string | undefined {
  const lower = name.toLowerCase();
  const extension = lower.includes(".") ? lower.split(".").pop()! : lower;
  const language = LANGUAGE_ALIASES[extension] ?? extension;
  return hljs.getLanguage(language) ? language : undefined;
}

function FileSource({ file }: { file: FilePreview }) {
  const [imageFailed, setImageFailed] = useState(false);
  const code = useMemo(() => {
    if (file.kind !== "text") return null;
    const lines = file.text.split(/\r\n|\n|\r/);
    if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    const shown = lines.slice(0, MAX_RENDERED_LINES);
    const text = shown.join("\n");
    const language = codeLanguage(file.name);
    return {
      text,
      highlighted: language && text.length < 300_000
        ? hljs.highlight(text, { language, ignoreIllegals: true }).value
        : undefined,
      numbers: shown.map((_, index) => index + 1).join("\n"),
      clipped: shown.length !== lines.length,
    };
  }, [file]);

  if (file.kind === "unsupported") return <p className="file-viewer__notice">{file.message}</p>;
  if (file.kind === "image") {
    return imageFailed ? (
      <p className="file-viewer__notice">This image could not be decoded.</p>
    ) : (
      <div className="file-viewer__image">
        <img src={file.url} alt={file.name} onError={() => setImageFailed(true)} />
      </div>
    );
  }
  if (!code?.text && !file.text) return <p className="file-viewer__notice">This file is empty.</p>;

  return code ? (
    <>
      <div className="file-viewer__source">
        <pre className="file-viewer__numbers" aria-hidden="true">{code.numbers}</pre>
        <pre className="file-viewer__code">
          {code.highlighted !== undefined ? (
            <code dangerouslySetInnerHTML={{ __html: code.highlighted }} />
          ) : <code>{code.text}</code>}
        </pre>
      </div>
      {code.clipped ? <p className="file-viewer__notice">Showing the first {MAX_RENDERED_LINES.toLocaleString()} lines.</p> : null}
    </>
  ) : null;
}

type DiffRow = {
  kind: "add" | "remove" | "context" | "header";
  previous?: number;
  next?: number;
  text: string;
};

function parseDiff(patch: string): { rows: DiffRow[]; clipped: boolean } {
  const lines = patch.replace(/\n$/, "").split(/\r?\n/);
  const rows: DiffRow[] = [];
  let oldLine = 0;
  let newLine = 0;
  let inHunk = false;

  for (const line of lines) {
    if (rows.length >= MAX_RENDERED_LINES) return { rows, clipped: true };
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
    if (hunk) {
      oldLine = Number(hunk[1]);
      newLine = Number(hunk[2]);
      inHunk = true;
      rows.push({ kind: "header", text: line });
      continue;
    }
    if (line.startsWith("diff --git ")) inHunk = false;
    if (!inHunk) {
      if (/^(diff --git |index |--- |\+\+\+ )/.test(line)) continue;
      rows.push({ kind: "header", text: line });
      continue;
    }
    switch (line[0]) {
      case "+":
        rows.push({ kind: "add", next: newLine++, text: line.slice(1) });
        break;
      case "-":
        rows.push({ kind: "remove", previous: oldLine++, text: line.slice(1) });
        break;
      case " ":
        rows.push({ kind: "context", previous: oldLine++, next: newLine++, text: line.slice(1) });
        break;
      default:
        rows.push({ kind: "header", text: line });
    }
  }
  return { rows, clipped: false };
}

function CodeDiff({ patch, historical }: { patch: string; historical: boolean }) {
  const { rows, clipped } = useMemo(() => parseDiff(patch), [patch]);
  if (!patch.trim()) {
    return <p className="file-viewer__notice">{historical ? "This edit made no text changes." : "No working-tree diff is available for this file."}</p>;
  }
  return (
    <>
      <div className="file-viewer__diff" aria-label="Code diff">
        {rows.map((row, index) =>
          row.kind === "header" ? (
            <div key={index} className="file-viewer__hunk">{row.text}</div>
          ) : (
            <div key={index} className="file-viewer__diff-row" data-kind={row.kind}>
              <span className="file-viewer__line" aria-hidden="true">{row.previous}</span>
              <span className="file-viewer__line" aria-hidden="true">{row.next}</span>
              <span className="file-viewer__marker">{row.kind === "add" ? "+" : row.kind === "remove" ? "−" : " "}</span>
              <code>{row.text}</code>
            </div>
          ),
        )}
      </div>
      {clipped ? <p className="file-viewer__notice">Showing the first {MAX_RENDERED_LINES.toLocaleString()} lines.</p> : null}
    </>
  );
}

type Content =
  | { kind: "source"; file: FilePreview }
  | { kind: "diff"; patch: string; historical: boolean }
  | { kind: "error"; message: string };

function ViewerContent({
  selection,
  view,
  editIndex,
}: {
  selection: FileViewerSelection;
  view: "diff" | "source";
  editIndex: number;
}) {
  const [content, setContent] = useState<Content | null>(null);

  useEffect(() => {
    if (selection.kind === "picked") return;
    let cancelled = false;

    const load = async (): Promise<Content> => {
      if (view === "source" || selection.kind === "source") {
        const file = await invoke<FilePreview>("workspace_preview_file", { path: selection.path });
        return { kind: "source", file };
      }
      const id = selection.editDiffIds[editIndex];
      if (id === null) {
        return { kind: "error", message: "A text diff could not be saved for this edit." };
      }
      if (id) {
        const patch = await invoke<string>("read_edit_diff", { id });
        return { kind: "diff", patch, historical: true };
      }
      if (selection.created) {
        const file = await invoke<FilePreview>("workspace_preview_file", { path: selection.path });
        if (file.kind !== "text" || !file.text) {
          return { kind: "source", file };
        }
        const lines = file.text.replace(/\r?\n$/, "").split(/\r?\n/);
        const patch = [`@@ -0,0 +1,${lines.length} @@`, ...lines.map((line) => `+${line}`)].join("\n");
        return { kind: "diff", patch, historical: false };
      }
      const patch = await invoke<string>("workspace_preview_git_diff", { path: selection.path });
      return { kind: "diff", patch, historical: false };
    };

    void load().then(
      (value) => {
        if (!cancelled) setContent(value);
      },
      (error: unknown) => {
        if (!cancelled) {
          setContent({
            kind: "error",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
    return () => { cancelled = true; };
  }, [selection, view, editIndex]);

  if (selection.kind === "picked") return <FileSource file={selection.file} />;
  if (!content) return <p className="file-viewer__notice" role="status">Loading…</p>;
  switch (content.kind) {
    case "source":
      return <FileSource file={content.file} />;
    case "diff":
      return <CodeDiff patch={content.patch} historical={content.historical} />;
    case "error":
      return <p className="file-viewer__notice" role="status">{content.message}</p>;
  }
}

export default function FileViewerPanel({
  selection,
  onClose,
}: {
  selection: FileViewerSelection;
  onClose: () => void;
}) {
  const [view, setView] = useState<"diff" | "source">(selection.kind === "change" ? "diff" : "source");
  const [editIndex, setEditIndex] = useState(0);
  const path = selection.kind === "picked" ? selection.file.path : selection.path;
  const name = selection.kind === "picked" ? selection.file.name : fileNameFromPath(path);
  const edits = selection.kind === "change" ? selection.editDiffIds : [];
  const diffTitle = edits[editIndex] !== undefined
    ? "Recorded diff"
    : selection.kind === "change" && selection.created
      ? "Current file as additions"
      : "Working-tree diff";

  return (
    <aside className="file-viewer" aria-label="File viewer">
      <div className="file-viewer__shell">
        <header className="file-viewer__head">
          <HugeiconsIcon icon={File01Icon} size={17} strokeWidth={2} aria-hidden="true" />
          <div className="file-viewer__heading">
            <h2 title={path}>{name}</h2>
            {path !== name ? <div className="file-viewer__path" title={path}>{path}</div> : null}
          </div>
          <button type="button" className="file-viewer__close" aria-label="Close file viewer" onClick={onClose}>
            <HugeiconsIcon icon={Cancel01Icon} size={17} strokeWidth={2} />
          </button>
        </header>
        {selection.kind === "change" ? (
          <div className="file-viewer__toolbar">
            <div className="file-viewer__modes" role="group" aria-label="File view">
              <button type="button" aria-pressed={view === "diff"} onClick={() => setView("diff")}>Diff</button>
              {!selection.deleted ? (
                <button type="button" aria-pressed={view === "source"} onClick={() => setView("source")}>Current file</button>
              ) : null}
            </div>
            {view === "diff" && edits.length > 1 ? (
              <select aria-label="Edit to review" value={editIndex} onChange={(event) => setEditIndex(Number(event.target.value))}>
                {edits.map((_, index) => (
                  <option key={index} value={index}>Edit {index + 1} of {edits.length}</option>
                ))}
              </select>
            ) : null}
            {view === "diff" ? <span className="file-viewer__diff-label">{diffTitle}</span> : null}
          </div>
        ) : null}
        <div key={`${view}-${editIndex}`} className="file-viewer__body" tabIndex={0}>
          <ViewerContent selection={selection} view={view} editIndex={editIndex} />
        </div>
      </div>
    </aside>
  );
}
