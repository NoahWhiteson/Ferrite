import { terminalAllowAlwaysEnabled } from "./approvalPolicy";

export type CommandApprovalDecision = "accept" | "decline" | "allow_always";

const STORAGE_KEY = "ade-command-auto-allow";

const resolvers = new Map<string, (decision: CommandApprovalDecision) => void>();

export function isCommandAutoAllowed(): boolean {
  if (!terminalAllowAlwaysEnabled()) return false;
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setCommandAutoAllowed(): void {
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    /* ignore */
  }
}

const earlyDecisions = new Map<string, CommandApprovalDecision>();

export function waitForCommandApproval(
  partId: string,
): Promise<CommandApprovalDecision> {
  const early = earlyDecisions.get(partId);
  if (early) {
    earlyDecisions.delete(partId);
    return Promise.resolve(early);
  }
  return new Promise((resolve) => {
    resolvers.set(partId, resolve);
  });
}

export function submitCommandApproval(
  partId: string,
  decision: CommandApprovalDecision,
): void {
  const resolve = resolvers.get(partId);
  if (resolve) {
    resolvers.delete(partId);
    resolve(decision);
    return;
  }
  earlyDecisions.set(partId, decision);
}