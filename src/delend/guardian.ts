// fluxling delend/guardian — proposal verification + landed-slice tracking
// Ported from ergane. Contract pinned by tests/delend.test.ts.

export type ProposalBudget = {
	tokens: number;
	runs: number;
	maxCostCents?: number;
};

export type ProposalGuard = {
	proposal: string;
	slice: string;
	budget: ProposalBudget;
};

export type GuardianVerdict =
	| { ok: true; message: string }
	| { ok: false; reason: "budget_exceeded" | "slice_overlap" | "invalid_slice_name" | "invalid_proposal"; message: string };

export const DEFAULT_BUDGET_LIMITS: ProposalBudget = {
	tokens: 50_000_000,
	runs: 200,
	maxCostCents: 5000,
};

const SLICE_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

/** Tracks (proposal, slice) pairs that already landed; overlap = reject. */
export class LandedSliceTracker {
	private landed = new Set<string>();

	recordLand(proposal: string, slice: string): void {
		this.landed.add(`${proposal}::${slice}`);
	}

	hasLanded(proposal: string, slice: string): boolean {
		return this.landed.has(`${proposal}::${slice}`);
	}
}

export function verifyProposal(
	proposal: ProposalGuard,
	limits: ProposalBudget = DEFAULT_BUDGET_LIMITS,
	tracker?: LandedSliceTracker,
): GuardianVerdict {
	if (!proposal.proposal || typeof proposal.proposal !== "string") {
		return { ok: false, reason: "invalid_proposal", message: "proposal id is empty" };
	}
	if (!SLICE_NAME_RE.test(proposal.slice)) {
		return { ok: false, reason: "invalid_slice_name", message: `invalid slice name: ${proposal.slice}` };
	}
	if (proposal.budget.tokens > limits.tokens || proposal.budget.runs > limits.runs) {
		return { ok: false, reason: "budget_exceeded", message: `proposal ${proposal.proposal} exceeds budget limits` };
	}
	if (tracker?.hasLanded(proposal.proposal, proposal.slice)) {
		return { ok: false, reason: "slice_overlap", message: `slice ${proposal.slice} already landed for ${proposal.proposal}` };
	}
	return { ok: true, message: `proposal ${proposal.proposal} approved` };
}

export function filterApproved(
	proposals: ProposalGuard[],
	limits: ProposalBudget = DEFAULT_BUDGET_LIMITS,
	tracker?: LandedSliceTracker,
): ProposalGuard[] {
	return proposals.filter((p) => verifyProposal(p, limits, tracker).ok);
}
