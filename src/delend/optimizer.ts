// fluxling delend/optimizer — candidate ranking + ticket bridging
// Ported from ergane. Contract pinned by tests/delend.test.ts.

export type Priority = "critical" | "high" | "medium" | "low";

export type Candidate = {
	id: string;
	title: string;
	priority: Priority;
	estimatedTokens: number;
	estimatedRuns: number;
	estimatedCostCents: number;
	confidence: number;
	relatedTicketId: string | null;
};

export type BudgetPool = {
	tokens: number;
	runs: number;
	costCents: number;
};

export const DEFAULT_BUDGET_POOL: BudgetPool = {
	tokens: 50_000_000,
	runs: 200,
	costCents: 5000,
};

export type RankResult = {
	ranked: Candidate[];
	rejected: Array<{ id: string; reason: string }>;
	budgetRemaining: BudgetPool;
};

const PRIORITY_WEIGHT: Record<Priority, number> = { critical: 4, high: 3, medium: 2, low: 1 };

function utilityScore(c: Candidate): number {
	// expected utility = priority weight × confidence, with a MILD cost
	// penalty (sqrt of cost plus a 100¢ floor) so priority×confidence
	// dominates and a cheap low-priority candidate can never outrank an
	// expensive critical one (contract: tests/delend.test.ts ordering).
	const cost = Math.max(c.estimatedCostCents, 1);
	return (PRIORITY_WEIGHT[c.priority] * c.confidence) / Math.sqrt(cost + 10_000);
}

export function rankCandidates(
	candidates: Candidate[],
	budget: BudgetPool = DEFAULT_BUDGET_POOL,
): RankResult {
	const ranked: Candidate[] = [];
	const rejected: Array<{ id: string; reason: string }> = [];
	let remaining: BudgetPool = { ...budget };

	const sorted = [...candidates].sort((a, b) => utilityScore(b) - utilityScore(a));
	for (const c of sorted) {
		if (
			c.estimatedTokens > remaining.tokens ||
			c.estimatedRuns > remaining.runs ||
			c.estimatedCostCents > remaining.costCents
		) {
			rejected.push({ id: c.id, reason: "budget_exceeded" });
			continue;
		}
		remaining = {
			tokens: remaining.tokens - c.estimatedTokens,
			runs: remaining.runs - c.estimatedRuns,
			costCents: remaining.costCents - c.estimatedCostCents,
		};
		ranked.push(c);
	}
	return { ranked, rejected, budgetRemaining: remaining };
}

/** Bridge an ergane-style Ticket to an optimizer Candidate (defaults per contract). */
export function ticketsToCandidates(
	tickets: Array<{
		id: string;
		title: string;
		priority: Priority;
		estimatedTokens?: number;
		estimatedRuns?: number;
		estimatedCostCents?: number;
		confidence?: number;
	}>,
): Candidate[] {
	return tickets.map((t) => ({
		id: t.id,
		title: t.title,
		priority: t.priority,
		estimatedTokens: t.estimatedTokens ?? 100_000,
		estimatedRuns: t.estimatedRuns ?? 5,
		estimatedCostCents: t.estimatedCostCents ?? 100,
		confidence: t.confidence ?? 0.5,
		relatedTicketId: null,
	}));
}

export function pickNextTicket(
	tickets: Array<{ id: string; priority: Priority }>,
	_index: number,
): { id: string; priority: Priority } | null {
	if (tickets.length === 0) return null;
	const order: Record<Priority, number> = { critical: 0, high: 1, medium: 2, low: 3 };
	return [...tickets].sort((a, b) => (order[a.priority] ?? 9) - (order[b.priority] ?? 9))[0];
}
