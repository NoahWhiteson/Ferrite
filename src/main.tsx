import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { prefetchCodexUsage } from "./codexUsageCache";
import { repairOpenAiOAuthFromStorage } from "./openaiSession";
import { applyAppearanceToDocument, loadAppearanceSettings } from "./settingsAppearance";
import "./index.css";

applyAppearanceToDocument(loadAppearanceSettings());
repairOpenAiOAuthFromStorage();
void prefetchCodexUsage();

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
