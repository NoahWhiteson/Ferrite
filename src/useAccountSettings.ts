import { useSyncExternalStore } from "react";
import {
  getAccountSettingsSnapshot,
  subscribeAccountSettings,
  type AccountSettings,
} from "./settingsAccount";

export function useAccountSettings(): AccountSettings {
  return useSyncExternalStore(
    subscribeAccountSettings,
    getAccountSettingsSnapshot,
    getAccountSettingsSnapshot,
  );
}