import {
  snapApprovalStrictness,
  type ApprovalStrictnessLevel,
} from "./approvalStrictnessLevels";
import { getApprovalStrictness } from "./settingsSecurity";

export type ToolRiskFlags = {
  destructive: boolean;
  requiresApproval?: boolean;
};

export function readToolRiskFlags(parsed: Record<string, unknown>): ToolRiskFlags {
  const destructive = parsed.destructive === true;
  const requiresApproval =
    parsed.requires_approval === true
      ? true
      : parsed.requires_approval === false
        ? false
        : undefined;
  return { destructive, requiresApproval };
}

export function chatApprovalDestructive(
  toolName: string,
  parsed: Record<string, unknown>,
): boolean {
  if (parsed.destructive === true) return true;
  if (parsed.destructive === false) return false;
  return toolName === "delete_chat" || toolName === "cleanup_chats";
}

function terminalNeedsApprovalAtLevel(
  level: ApprovalStrictnessLevel,
  flags: ToolRiskFlags,
): boolean {
  switch (level) {
    case 0:
      return false;
    case 25:
      if (flags.destructive || flags.requiresApproval === true) return true;
      return false;
    case 50:
      if (flags.destructive || flags.requiresApproval === true) return true;
      if (flags.requiresApproval === false) return false;
      return false;
    case 75:
      if (flags.requiresApproval === false && !flags.destructive) return false;
      return true;
    case 100:
      return true;
    default:
      return true;
  }
}

export function terminalExecNeedsApproval(
  flags: ToolRiskFlags,
  globalAutoAllow: boolean,
): boolean {
  if (globalAutoAllow) return false;
  const level = snapApprovalStrictness(getApprovalStrictness());
  return terminalNeedsApprovalAtLevel(level, flags);
}

export function terminalAllowAlwaysEnabled(): boolean {
  return snapApprovalStrictness(getApprovalStrictness()) < 100;
}