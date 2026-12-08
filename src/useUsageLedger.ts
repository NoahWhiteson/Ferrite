import { useSyncExternalStore } from "react";
import {
  getUsageEventsSnapshot,
  getUsageSummarySnapshot,
  subscribeUsageLedger,
  type UsageEvent,
  type UsageSummary,
} from "./usageLedger";

export function useUsageSummary(): UsageSummary {
  return useSyncExternalStore(
    subscribeUsageLedger,
    getUsageSummarySnapshot,
    getUsageSummarySnapshot,
  );
}

export function useUsageEvents(): UsageEvent[] {
  return useSyncExternalStore(
    subscribeUsageLedger,
    getUsageEventsSnapshot,
    getUsageEventsSnapshot,
  );
}