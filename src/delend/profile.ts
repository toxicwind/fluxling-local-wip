// fluxling delend/profile — worktree ref + merge policy
// Ported from ergane (ex corral, ex super-ralph). Contract pinned by
// tests/delend.test.ts (originally ergane tests/hephaistos-integration.test.ts).

export type MergePolicy =
	| { type: "squash" }
	| { type: "fast-forward" }
	| { type: "rebase"; preserveCommits: boolean };

export type WorktreeRefInput = {
	agent: string;
	kind: string;
	proposal: string;
	slice: string;
	generation?: number;
	topic: string;
};

export const DEFAULT_MERGE_POLICY: MergePolicy = { type: "squash" };

export function getWorktreeRef(input: WorktreeRefInput): string {
	const gen = input.generation ?? 1;
	return `wip/${input.agent}/${input.kind}/${input.proposal}-${input.slice}-g${gen}/${input.topic}`;
}

export function parseWorktreeRef(ref: string): WorktreeRefInput | null {
	const m = ref.match(/^wip\/([^/]+)\/([^/]+)\/([^/]+)-([^-]+)-g(\d+)\/(.+)$/);
	if (!m) return null;
	return {
		agent: m[1],
		kind: m[2],
		proposal: m[3],
		slice: m[4],
		generation: Number(m[5]),
		topic: m[6],
	};
}

export function getMergePolicy(
	ticket: { priority: "critical" | "high" | "medium" | "low"; kind: string },
): MergePolicy {
	if (ticket.priority === "critical") return { type: "fast-forward" };
	if (ticket.kind === "merge") return { type: "rebase", preserveCommits: true };
	return DEFAULT_MERGE_POLICY;
}
