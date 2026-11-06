# AGENTS.md — fluxling (consolidated fluxling product)

> **Living code (2026-11-04, architect directive).** fluxling is the
> consolidation of the fluxling family — patchling (transformation),
> code-racer (racing), rig (harness). Agents MAY modify, mutate, and add to it
> as they use it. Do not treat any part as frozen. Extend additive-only and
> keep each family member's public contract.

## What fluxling is

fluxling is the umbrella product for the estate's natural-language code
-transformation and empirical strategy-racing lane. It consolidates:

| Member | Role | Lives at |
|---|---|---|
| `fluxling.transform` | bounded NL code transformation (`generate_diff`/`smartapply`/`mutate`) | `pens/fluxling/products/fluxling-transform` |
| `fluxling.race` | race candidate strategies, first-passing-acceptance-test wins | `pens/fluxling/products/code-racer` |
| `fluxling.rig` | agent-loop / rig harness around the transform | `pens/fluxling/products/fluxling-rig` |
| `fluxling.freeinference` | freeinference/qwen backend via rhodochrosite :25193 | `pens/fluxling/products/fluxling-transform/patchling/freeinference.py` |

## Living-code rules

1. **Modify in place**: fix a missing/wrong transform, backend, or CLI surface
   here — root cause, real committed file.
2. **Add freely**: new backends (freeinference/qwen via the estate router,
   nvidia, etc.), new diff strategies, new `mutate` rules, new CLI flags — all
   welcome.
3. **Race before you settle**: when choosing between two transformation or
   routing approaches, race them with `fluxling.race` (first-passing
   acceptance-test wins) and record the winner in the commit.
4. **Keep the contracts**: `generate_diff` / `smartapply` / `mutate` /
   `build_environment` (transform), `run_candidate` / `winners` (race), and
   the rig loop (rig) are the public API. Extend additive-only; never break a
   caller.
5. **No agent harness in transform**: patchling stays a bounded primitive
   (files in, files out, no filesystem access, no agent loop). Agent loops
   live in `fluxling.rig` / the estate.

## Backends

- `freeinference` — routes through rhodochrosite :25193, default model
  `qwen3.6-35b` (bare; prefixed ids 404 on :25193, anomaly #38). Router key
  from `~/.tau/router.key` or `PATCHLING_ROUTER_KEY`.
- `nano-gpt` — upstream default (unchanged).
- Add new backends behind the same `generate_diff` seam; a caller must not
  need to know which backend produced the diff.

## Build / test

```bash
# transform (patchling)
pip install -e . && pytest tests/   # 55+ tests
# race (code-racer)
bun run_candidate.py --help
# rig
bun rig_agent.py --help
```

## Conventions

- Python transform (patchling), Bun/TS race + rig. Follow existing module
  layout.
- `smartapply` is the crown jewel: per-file AI-assisted patch resolution that
  survives fuzzy hunks / renames / new files. Preserve and harden it.
- Commit imperative mood, scope prefix (`transform:`, `race:`, `rig:`,
  `docs:`).

## Don't

- Don't add a filesystem-walking agent loop to the transform (that's rig).
- Don't silently swap the default backend without a race + docs note.
- Don't break `smartapply`'s tolerance for real-world rejected diffs.
