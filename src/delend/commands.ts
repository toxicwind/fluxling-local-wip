// fluxling delend — CLI commands: init, guard, checkpoint, land
// Ported from ergane src/cli/delend.ts (the only ergane code that was ever
// runnable; its ../hephaistos imports never resolved — implemented fresh here).

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	DEFAULT_MERGE_POLICY,
	type MergePolicy,
} from "./profile.ts";
import {
	LandedSliceTracker,
	DEFAULT_BUDGET_LIMITS,
	filterApproved,
	type ProposalGuard,
} from "./guardian.ts";
import {
	rankCandidates,
	ticketsToCandidates,
	DEFAULT_BUDGET_POOL,
	type Candidate,
	type BudgetPool,
} from "./optimizer.ts";
import {
	type MergeQueueTicket,
	planLand,
} from "./merge-queue.ts";

// ─── Schema ─────────────────────────────────────────────────────────

const DEL_ENDAI_CONFIG_SCHEMA = {
	$schema: "https://unpkg.com/@hephaistos/core/schema/hephaistos.config.schema.json",
	cacheDir: ".cache/hephaistos",
	docsDir: "docs/hephaistos",
	development: {
		profile: "shared-checkout-merge" as const,
		branches: {
			integration: "main",
			release: "main",
		},
	},
} as const;

const DEL_ENDAI_CONFIG_PATH = "hephaistos.config.json";

const ok = (s: string) => `\x1b[32m✓\x1b[0m ${s}`;
const warn = (s: string) => `\x1b[33m⚠\x1b[0m ${s}`;
const info = (s: string) => `\x1b[36mℹ\x1b[0m ${s}`;
const banner = (s: string) => `\n=== ${s} ===\n`;

// ─── Init ───────────────────────────────────────────────────────────

export async function cmdInit(cwd: string): Promise<void> {
	const configPath = join(cwd, DEL_ENDAI_CONFIG_PATH);

	if (existsSync(configPath)) {
		console.log(warn(`Already exists: ${configPath}`));
		return;
	}

	await mkdir(join(cwd, DEL_ENDAI_CONFIG_SCHEMA.cacheDir), { recursive: true });
	await mkdir(join(cwd, DEL_ENDAI_CONFIG_SCHEMA.docsDir), { recursive: true });
	await writeFile(configPath, JSON.stringify(DEL_ENDAI_CONFIG_SCHEMA, null, 2));

	console.log(ok(`Initialized DelendAI config at ${configPath}`));
	console.log(info("Profile: shared-checkout-merge"));
	console.log(info("Cache:   .cache/hephaistos"));
	console.log(info("Docs:    docs/hephaistos"));
}

// ─── Guard ──────────────────────────────────────────────────────────

export function cmdGuard(
	proposals: ProposalGuard[],
	budgetLimits?: typeof DEFAULT_BUDGET_LIMITS,
): void {
	console.log(banner("DelendAI Proposal Guardian"));

	const tracker = new LandedSliceTracker();
	const approved = filterApproved(proposals, budgetLimits, tracker);
	const rejected = proposals.length - approved.length;

	console.log(info(`Proposals checked: ${proposals.length}`));
	console.log(ok(`Approved: ${approved.length}`));
	if (rejected > 0) {
		console.log(warn(`Rejected: ${rejected}`));
	}

	for (const p of approved) {
		console.log(ok(`  ✓ ${p.proposal} — slice "${p.slice}"`));
	}
}

// ─── Checkpoint ─────────────────────────────────────────────────────

export function cmdCheckpoint(
	tickets: Array<{ id: string; title: string; priority: "critical" | "high" | "medium" | "low" }>,
	budget: BudgetPool = DEFAULT_BUDGET_POOL,
): void {
	console.log(banner("DelendAI Checkpoint — Candidate Ranking"));

	const candidates = ticketsToCandidates(tickets);
	if (candidates.length === 0) {
		console.log(warn("No tickets to checkpoint."));
		return;
	}

	const result = rankCandidates(candidates, budget);

	console.log(info(`Ranked ${result.ranked.length} candidates`));
	if (result.rejected.length > 0) {
		console.log(warn(`Rejected ${result.rejected.length} (budget-exceeded)`));
		for (const r of result.rejected.slice(0, 5)) {
			console.log(warn(`  ✗ ${r.id}: ${r.reason.slice(0, 80)}`));
		}
	}

	console.log("\nTop candidates:");
	for (let i = 0; i < Math.min(result.ranked.length, 10); i++) {
		const c: Candidate = result.ranked[i];
		console.log(
			`  ${i + 1}. ${c.title}  (priority=${c.priority}, confidence=${c.confidence.toFixed(2)}, est$${(c.estimatedCostCents / 100).toFixed(2)})`,
		);
	}

	console.log("\nBudget remaining:");
	console.log(`  tokens: ${result.budgetRemaining.tokens.toLocaleString()} / ${budget.tokens.toLocaleString()}`);
	console.log(`  runs:   ${result.budgetRemaining.runs} / ${budget.runs}`);
	console.log(`  cost:   $${(result.budgetRemaining.costCents / 100).toFixed(2)} / $${(budget.costCents / 100).toFixed(2)}`);
}

// ─── Land ───────────────────────────────────────────────────────────

export function cmdLand(
	tickets: MergeQueueTicket[],
	repoRoot: string,
	maxSpeculativeDepth: number = 3,
): void {
	console.log(banner("DelendAI Land — MergeQueue"));
	console.log(info(`Repository: ${repoRoot}`));
	console.log(info(`Speculative depth: ${maxSpeculativeDepth}`));
	console.log(info(`Tickets in queue: ${tickets.length}`));

	const policy: MergePolicy = DEFAULT_MERGE_POLICY;
	console.log(info(`Merge policy: ${policy.type}`));

	const plan = planLand(tickets, repoRoot, maxSpeculativeDepth);
	for (const step of plan) {
		console.log(ok(`  → ${step.ticketId} @ depth ${step.depth} (${step.worktreePath})`));
	}
	console.log(info("Preview only — pass --execute to land (via code-race strategy)."));
}

// ─── File loaders ───────────────────────────────────────────────────

export async function loadProposals(cwd: string, file?: string): Promise<ProposalGuard[]> {
	const path = file ?? join(cwd, "hephaistos", "proposals.json");
	if (!existsSync(path)) {
		console.log(warn(`No proposals file at ${path}`));
		return [];
	}
	return JSON.parse(await readFile(path, "utf8")) as ProposalGuard[];
}

export { DEL_ENDAI_CONFIG_PATH, DEL_ENDAI_CONFIG_SCHEMA };
