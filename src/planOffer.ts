export type PlanOfferDecision = "accept" | "decline";

const resolvers = new Map<string, (decision: PlanOfferDecision) => void>();
const earlyDecisions = new Map<string, PlanOfferDecision>();

export function waitForPlanOffer(partId: string): Promise<PlanOfferDecision> {
  const early = earlyDecisions.get(partId);
  if (early) {
    earlyDecisions.delete(partId);
    return Promise.resolve(early);
  }
  return new Promise((resolve) => {
    resolvers.set(partId, resolve);
  });
}

export function submitPlanOffer(
  partId: string,
  decision: PlanOfferDecision,
): void {
  const resolve = resolvers.get(partId);
  if (resolve) {
    resolvers.delete(partId);
    resolve(decision);
    return;
  }
  earlyDecisions.set(partId, decision);
}