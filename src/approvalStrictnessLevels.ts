export const APPROVAL_STRICTNESS_NOTCHES = [0, 25, 50, 75, 100] as const;

export type ApprovalStrictnessLevel =
  (typeof APPROVAL_STRICTNESS_NOTCHES)[number];

export type ApprovalStrictnessMeta = {
  value: ApprovalStrictnessLevel;
  title: string;
  summary: string;
};

export const APPROVAL_STRICTNESS_META: Record<
  ApprovalStrictnessLevel,
  ApprovalStrictnessMeta
> = {
  0: {
    value: 0,
    title: "Run everything",
    summary:
      "Background shell commands run without a card, even when marked destructive. Fastest; you may get commands you did not intend.",
  },
  25: {
    value: 25,
    title: "Mostly auto",
    summary:
      "Auto-run unless the model marks a command destructive or sets requires_approval: true. Routine installs and builds usually skip the card.",
  },
  50: {
    value: 50,
    title: "Balanced",
    summary:
      "Auto-run safe, non-destructive commands. Pause for destructive commands or when the model asks for approval.",
  },
  75: {
    value: 75,
    title: "Mostly ask",
    summary:
      "Pause by default. Only auto-run when the command is non-destructive and the model sets requires_approval: false.",
  },
  100: {
    value: 100,
    title: "Ask for everything",
    summary:
      "Every background shell command needs your approval. Allow Always is disabled at this level.",
  },
};

export function snapApprovalStrictness(n: number): ApprovalStrictnessLevel {
  let best: ApprovalStrictnessLevel = 50;
  let bestDist = Infinity;
  for (const notch of APPROVAL_STRICTNESS_NOTCHES) {
    const d = Math.abs(n - notch);
    if (d < bestDist) {
      best = notch;
      bestDist = d;
    }
  }
  return best;
}

export function approvalStrictnessMeta(
  value: number,
): ApprovalStrictnessMeta {
  return APPROVAL_STRICTNESS_META[snapApprovalStrictness(value)];
}

export function nextNotch(
  value: number,
  direction: -1 | 1,
): ApprovalStrictnessLevel {
  const current = snapApprovalStrictness(value);
  const idx = APPROVAL_STRICTNESS_NOTCHES.indexOf(current);
  const nextIdx = Math.min(
    APPROVAL_STRICTNESS_NOTCHES.length - 1,
    Math.max(0, idx + direction),
  );
  return APPROVAL_STRICTNESS_NOTCHES[nextIdx]!;
}