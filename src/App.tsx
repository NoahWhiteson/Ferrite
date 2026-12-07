import { useEffect, useRef, useState } from "react";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  AttachmentIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SendIcon,
} from "@hugeicons/core-free-icons";
import { ModelSelect, type ModelId } from "./ModelSelect";
import "./App.css";

export default function App() {
  const [message, setMessage] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarQuery, setSidebarQuery] = useState("");
  const [modelId, setModelId] = useState<ModelId>("gpt-6.2-sol");
  const [showPerf, setShowPerf] = useState(false);
  const [fps, setFps] = useState(0);
  const frames = useRef(0);
  const lastTick = useRef(performance.now());

  useEffect(() => {
    let id = 0;
    const loop = (t: number) => {
      frames.current += 1;
      const dt = t - lastTick.current;
      if (dt >= 1000) {
        setFps((frames.current * 1000) / dt);
        frames.current = 0;
        lastTick.current = t;
      }
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.shiftKey && e.key.toLowerCase() === "f") setShowPerf((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="app">
      <aside className={`sidebar${sidebarOpen ? "" : " sidebar--collapsed"}`}>
        <div className="sidebar-header">
          {sidebarOpen ? <span className="sidebar-brand">Ferrite</span> : null}
          <button
            type="button"
            className="sidebar-collapse"
            aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
            aria-expanded={sidebarOpen}
            onClick={() => setSidebarOpen((o) => !o)}
          >
            <HugeiconsIcon
              icon={sidebarOpen ? PanelLeftCloseIcon : PanelLeftOpenIcon}
              size={20}
              strokeWidth={2}
            />
          </button>
        </div>

        {sidebarOpen ? (
          <>
            <input
              type="search"
              className="sidebar-input"
              placeholder="Search…"
              value={sidebarQuery}
              onChange={(e) => setSidebarQuery(e.target.value)}
              aria-label="Search projects and chats"
            />

            <section className="sidebar-section">
              <h2 className="sidebar-label">Projects</h2>
              <p className="sidebar-empty">You have no projects</p>
            </section>

            <section className="sidebar-section">
              <h2 className="sidebar-label">Chats</h2>
              <p className="sidebar-empty">You Have No Chats</p>
            </section>
          </>
        ) : null}
      </aside>

      <main className="main">
        <div className="hero">
          <h1 className="headline">What do you want to build today?</h1>

          <div className="composer">
            <textarea
              className="composer-input"
              placeholder="Ask ADE…"
              rows={1}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
            />
            <div className="composer-toolbar">
              <ModelSelect modelId={modelId} onModelChange={setModelId} />
              <button type="button" className="icon-btn" aria-label="Attach file">
                <HugeiconsIcon icon={AttachmentIcon} size={18} strokeWidth={2} />
              </button>
              <div className="toolbar-spacer" />
              <button type="button" className="send-btn" aria-label="Send">
                <HugeiconsIcon icon={SendIcon} size={18} strokeWidth={2} />
              </button>
            </div>
          </div>
        </div>
      </main>

      {showPerf && (
        <div className="perf">
          <strong>Performance</strong>
          <div>FPS: {fps.toFixed(1)}</div>
          <div className="perf-hint">Shift+F — hide</div>
        </div>
      )}
    </div>
  );
}