// fluxling delend/merge-queue — speculative merge queue types + coordination core
// Ported from ergane src/mergeQueue (coordinator/ops/prompt). The React/smthrs
// orchestration layer is NOT ported: fluxling is CLI-native; land execution
// delegates to jj/git ops below.

export type MergeQueueOrderingStrategy =
	| "report-complete-fifo"
	| "priority"
	| "ticket-order";

export type MergeQueueTicket = {
	ticketId: string;
	ticketTitle: string;
	ticketCategory: string;
	priority: "critical" | "high" | "medium" | "low";
	reportIteration: number;
	worktreePath: string;
};

export type MergeQueueLandResult = {
	merged: boolean;
	mergeCommit: string | null;
	ciPassed: boolean;
	summary: string;
	evicted: boolean;
	evictionReason: string | null;
	evictionDetails: string | null;
	attemptedLog: string | null;
	attemptedDiffSummary: string | null;
	landedOnMainSinceBranch: string | null;
};

export type QueueEntry = {
	ticket: MergeQueueTicket;
	status: "pending" | "resolved";
	readyForQueue: boolean;
	enqueueSeq: number;
	snapshotIndex: number;
	invalidatedCount: number;
	result?: MergeQueueLandResult;
	waiters: Array<(result: MergeQueueLandResult) => void>;
};

export type CommandResult = { code: number; stdout: string; stderr: string };

export const REQUEST_MARKER = "FLUXLING_MERGE_QUEUE_REQUEST";

export function buildSpeculativeMergeQueuePrompt(ticket: MergeQueueTicket, depth: number): string {
	return [
		`${REQUEST_MARKER}: speculative merge`,
		`ticket: ${ticket.ticketId} (${ticket.priority})`,
		`worktree: ${ticket.worktreePath}`,
		`depth: ${depth}`,
	].join("\n");
}

export function extractRequestFromPrompt(prompt: string): string | null {
	const i = prompt.indexOf(REQUEST_MARKER);
	return i >= 0 ? prompt.slice(i) : null;
}

const priorityRank: Record<MergeQueueTicket["priority"], number> = {
	critical: 0,
	high: 1,
	medium: 2,
	low: 3,
};

/** Order queue entries per strategy. Pure; no I/O. */
export function orderQueue(
	entries: QueueEntry[],
	strategy: MergeQueueOrderingStrategy,
): QueueEntry[] {
	const copy = [...entries];
	switch (strategy) {
		case "priority":
			return copy.sort((a, b) => priorityRank[a.ticket.priority] - priorityRank[b.ticket.priority]);
		case "ticket-order":
			return copy.sort((a, b) => a.ticket.ticketId.localeCompare(b.ticket.ticketId));
		case "report-complete-fifo":
		default:
			return copy.sort((a, b) => a.enqueueSeq - b.enqueueSeq);
	}
}

/** CLI-level land preview: what would the queue do for these tickets? */
export function planLand(
	tickets: MergeQueueTicket[],
	repoRoot: string,
	maxSpeculativeDepth = 3,
): Array<{ ticketId: string; depth: number; worktreePath: string }> {
	return tickets
		.slice(0, Math.max(maxSpeculativeDepth, 1) * 4)
		.map((t, i) => ({
			ticketId: t.ticketId,
			depth: Math.min(i, maxSpeculativeDepth),
			worktreePath: t.worktreePath || `${repoRoot}/.worktrees/${t.ticketId}`,
		}));
}
