import { HugeiconsIcon } from "@hugeicons/react";
import { Folder01Icon, ImageAdd01Icon } from "@hugeicons/core-free-icons";
import { useEffect, useRef, useState } from "react";
import { newProjectId, type Project } from "./chatWorkspace";
import { Modal } from "./Modal";
import {
  defaultProjectPathFallback,
  expandHomePath,
  isTauriApp,
} from "./projectPaths";
import { readAvatarFile } from "./settingsAccount";

export type ProjectModalMode = "create" | "edit";

type Props = {
  open: boolean;
  mode?: ProjectModalMode;
  editingProject?: Project | null;
  assignChatId?: string | null;
  onClose: () => void;
  onCreated: (project: Project, assignChatId: string | null) => void;
  onUpdated?: (project: Project) => void;
};

export function ProjectCreateModal({
  open,
  mode = "create",
  editingProject = null,
  assignChatId = null,
  onClose,
  onCreated,
  onUpdated,
}: Props) {
  const isEdit = mode === "edit" && editingProject != null;
  const titleRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState("");
  const [path, setPath] = useState("");
  const [pathIsCustom, setPathIsCustom] = useState(false);
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (isEdit && editingProject) {
      setTitle(editingProject.name);
      setPath(editingProject.path);
      setPathIsCustom(true);
      setLogoDataUrl(editingProject.logoDataUrl ?? null);
    } else {
      setTitle("");
      setPath("");
      setPathIsCustom(false);
      setLogoDataUrl(null);
    }
    setError(null);
    setBusy(false);
  }, [open, isEdit, editingProject?.id]);

  useEffect(() => {
    if (!open || pathIsCustom || isEdit) return;
    const name = title.trim();
    if (!name) {
      setPath("");
      return;
    }

    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        if (isTauriApp()) {
          const { invoke } = await import("@tauri-apps/api/core");
          const resolved = await invoke<string>("default_project_path", {
            title: name,
          });
          if (!cancelled) setPath(resolved);
        } else if (!cancelled) {
          setPath(defaultProjectPathFallback(name));
        }
      } catch {
        if (!cancelled) setPath(defaultProjectPathFallback(name));
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [open, title, pathIsCustom, isEdit]);

  const pickFolder = async () => {
    setError(null);
    try {
      if (!isTauriApp()) {
        setError("Folder picker is available in the Ferrite desktop app.");
        return;
      }
      const { open: openDialog } = await import("@tauri-apps/plugin-dialog");
      const picked = await openDialog({
        directory: true,
        multiple: false,
        title: "Choose project folder",
      });
      if (typeof picked === "string") {
        setPath(picked);
        setPathIsCustom(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = title.trim();
    if (!name) {
      setError("Project title is required.");
      return;
    }

    setBusy(true);
    setError(null);

    try {
      const customPath = pathIsCustom && path.trim();
      let resolvedPath = customPath ? path.trim() : "";

      if (isTauriApp()) {
        const { invoke } = await import("@tauri-apps/api/core");
        if (!resolvedPath) {
          resolvedPath = await invoke<string>("default_project_path", {
            title: name,
          });
        }
        resolvedPath = expandHomePath(resolvedPath);
        resolvedPath = await invoke<string>("ensure_project_directory", {
          path: resolvedPath,
        });
      } else {
        resolvedPath = expandHomePath(
          resolvedPath || defaultProjectPathFallback(name),
        );
      }

      if (isEdit && editingProject) {
        onUpdated?.({
          ...editingProject,
          name,
          path: resolvedPath,
          logoDataUrl,
        });
      } else {
        onCreated(
          {
            id: newProjectId(),
            name,
            path: resolvedPath,
            logoDataUrl,
            createdAt: Date.now(),
          },
          assignChatId,
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={isEdit ? "Edit project" : "New project"}
      width={440}
      bodyMaxHeight={520}
      panelClassName="project-create-modal"
      initialFocusRef={titleRef}
    >
      <form className="project-create-form" onSubmit={onSubmit}>
        <div className="project-create-identity-block">
          <span className="settings-field__label">Title</span>
          <div className="project-create-identity">
          <div className="project-create-logo">
            <button
              type="button"
              className={`project-create-logo__preview${logoDataUrl ? " project-create-logo__preview--has-image" : ""}`}
              style={
                logoDataUrl
                  ? {
                      backgroundImage: `url(${logoDataUrl})`,
                      backgroundSize: "cover",
                      backgroundPosition: "center",
                    }
                  : undefined
              }
              aria-label={logoDataUrl ? "Change project logo" : "Upload project logo"}
              onClick={() => fileRef.current?.click()}
            >
              {!logoDataUrl ? (
                <span className="project-create-logo__initial" aria-hidden>
                  {nameInitial(title)}
                </span>
              ) : null}
              <span className="project-create-logo__upload-hint" aria-hidden>
                <HugeiconsIcon icon={ImageAdd01Icon} size={18} strokeWidth={2} />
              </span>
            </button>
            {logoDataUrl ? (
              <button
                type="button"
                className="project-create-logo__remove"
                aria-label="Remove logo"
                onClick={() => setLogoDataUrl(null)}
              >
                Remove
              </button>
            ) : null}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              const data = await readAvatarFile(file);
              if (data) setLogoDataUrl(data);
            }}
          />
          <div className="project-create-identity__col">
            <input
              ref={titleRef}
              className="settings-input project-create-title-input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="My app"
              autoComplete="off"
              aria-label="Project title"
            />
          </div>
          </div>
        </div>

        <div className="project-create-path settings-field">
          <span className="settings-field__label">Location</span>
          <div className="project-create-path__row">
            <input
              className="settings-input"
              value={path}
              onChange={(e) => {
                setPath(e.target.value);
                setPathIsCustom(true);
              }}
              placeholder="~/Documents/Ferrite/my-app"
              spellCheck={false}
            />
            <button
              type="button"
              className="settings-btn project-create-browse"
              onClick={pickFolder}
            >
              <HugeiconsIcon icon={Folder01Icon} size={16} strokeWidth={2} />
              Browse
            </button>
          </div>
          <p className="project-create-hint">
            Leave blank or use Browse; otherwise we create{" "}
            <code>~/Documents/Ferrite/&lt;slug&gt;</code>.
          </p>
        </div>

        {error ? <p className="project-create-error">{error}</p> : null}

        <div className="project-create-actions">
          <button
            type="button"
            className="settings-btn settings-btn--muted"
            onClick={onClose}
            disabled={busy}
          >
            Cancel
          </button>
          <button type="submit" className="settings-btn project-create-submit" disabled={busy}>
            {busy
              ? isEdit
                ? "Saving…"
                : "Creating…"
              : isEdit
                ? "Save changes"
                : "Create project"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function nameInitial(title: string): string {
  const t = title.trim();
  return t ? (t[0]?.toUpperCase() ?? "P") : "P";
}