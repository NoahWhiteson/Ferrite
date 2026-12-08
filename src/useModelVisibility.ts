import { useSyncExternalStore } from "react";
import {
  getModelVisibilitySnapshot,
  subscribeModelVisibility,
} from "./modelVisibility";

export function useModelVisibility(): ReadonlySet<import("./models").ModelId> {
  return useSyncExternalStore(
    subscribeModelVisibility,
    getModelVisibilitySnapshot,
    getModelVisibilitySnapshot,
  );
}