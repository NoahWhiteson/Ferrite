import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { prefetchCodexModelCatalog } from "./codexModels";
import { prefetchCursorConnection } from "./cursorConnection";
import { prefetchCodexUsage } from "./codexUsageCache";
import { repairOpenAiOAuthFromStorage } from "./openaiSession";
import { applyAppearanceToDocument, loadAppearanceSettings } from "./settingsAppearance";
import "./index.css";

applyAppearanceToDocument(loadAppearanceSettings());

if ("__TAURI_INTERNALS__" in window) {
  document.documentElement.classList.add("tauri-desktop");
  if (/Mac|iPhone|iPad|iPod/.test(navigator.platform)) {
    document.documentElement.classList.add("tauri-macos");
  }
}
repairOpenAiOAuthFromStorage();
void prefetchCodexUsage();
void prefetchCodexModelCatalog();
prefetchCursorConnection();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
