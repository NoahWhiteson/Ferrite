import { useSyncExternalStore } from "react";
import {
  getAppearanceSnapshot,
  subscribeAppearance,
  type AppearanceSettings,
} from "./settingsAppearance";

export function useAppearanceSettings(): AppearanceSettings {
  return useSyncExternalStore(
    subscribeAppearance,
    getAppearanceSnapshot,
    getAppearanceSnapshot,
  );
}