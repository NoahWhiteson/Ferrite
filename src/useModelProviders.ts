import { useSyncExternalStore } from "react";
import {
  getModelProvidersSnapshot,
  subscribeModelProviders,
  type ProviderAccount,
  type ProviderId,
} from "./modelProviders";

export function useModelProviders(): Record<ProviderId, ProviderAccount> {
  return useSyncExternalStore(
    subscribeModelProviders,
    getModelProvidersSnapshot,
    getModelProvidersSnapshot,
  );
}