<div align="center">

# ⚡ fluxling

**The estate's natural-language code-transformation + strategy-racing lane — self-aware, router-routed, SSH-native.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg?style=for-the-badge)](LICENSE)
[![Runtime: Bun ≥1.4](https://img.shields.io/badge/runtime-bun%20%E2%89%A51.4-black?style=for-the-badge&logo=bun)](https://bun.sh)
[![Router: rhodochrosite](https://img.shields.io/badge/router-rhodochrosite-10b981?style=for-the-badge)](https://github.com/toxicwind/rhodochrosite)
[![Trio-aware](https://img.shields.io/badge/trio-aware-8A2BE2?style=for-the-badge)](https://github.com/toxicwind/trio)
[![Argos-aware](https://img.shields.io/badge/argos-aware-7c3aed?style=for-the-badge)](https://github.com/toxicwind/xerj)

</div>

---

**fluxling** turns a natural-language goal into a working code diff — and it's
**aware of its own ecosystem**: it traces routes with **trio**, recalls the
estate's docs with **argos**, routes every LLM call through the **rhodochrosite
router**, and transforms files **over SSH** (sshpass-native). It's the
transformation lane the estate's agents use.

## Why fluxling is different

- **Self-aware, not blind.** `--trio` embeds trio's route-trace (the dispatch
  table + handlers) into the diff prompt; `--argos` recalls the pens-corpus
  docs. The model sees the code structure and the estate's context, not just
  the raw file.
- **Router-routed.** Every LLM call goes through the **rhodochrosite router**
  (`:25193`) — the estate's canonical entry — never direct freeinference. No
  "Provider is overloaded" loops.
- **SSH-native.** `--remote host --ssh-pass pass` reads, transforms, and
  applies diffs on remote boxes (CoreELEC, etc.) directly.
- **Nested async.** No blocking `spawnSync` — every subprocess is `Bun.spawn`
  + `await` (the 5-times rule: modular, entrypoint'd, token-friendly).
- **Autonomous smell detection.** `fluxling smell <dir>` finds the worst code
  smells (200+ line monoliths, bare excepts) and refactors them.

## Quickstart

```bash
# Transform a local file (print diff only)
bun bin/fluxling.ts transform "Add a comment" ./src/file.ts

# Transform + write back
bun bin/fluxling.ts transform "Add a comment" --apply ./src/file.ts

# Transform a file on the CoreELEC box (SSH)
bun bin/fluxling.ts transform "Fix the media URL" \
  --remote 10.0.0.246 --ssh-pass coreelec \
  "/storage/.kodi/addons/plugin.video.eternal/resources/lib/modules/kodi_utils.py"

# Trio + argos aware (route-trace + corpus recall in the diff prompt)
bun bin/fluxling.ts transform "Refactor the scraper" --trio ./src/scraper.ts

# Autonomous smell detection + refactor
bun bin/fluxling.ts smell ./src --apply

# Long/large transforms: run in the background, collect after
# (file contents ride the argv env — batch small or go background)
```

## Commands

| Command | What it does |
|---|---|
| `transform "<goal>" [--files ...]` | Generate a diff for a goal via the router; `--apply` writes it back |
| `transform --trio` | + trio route-trace + argos corpus recall in the prompt |
| `transform --remote <host> --ssh-pass <pass>` | Read/transform files on a remote box over SSH |
| `transform --model <id>` | Override the router model (default `qwen3.6-35b`) |
| `smell <dir> [--goal X] [--apply]` | Detect + refactor the worst code smells |
| `docs-organize` | Reorganize docs |
| `race` | (delegates to code-racer) |
| `rig` | (delegates to codeflux-rig) |

### Flags that matter

- `--apply` — write the generated diff back to the target file(s), local or
  remote. Without it fluxling only prints the diff.
- `--remote <host> --ssh-pass <pass>` — transform over SSH. Defaults resolve
  from `FLUXLING_SSH_HOST`/`FLUXLING_SSH_PASS`, then
  `bin/fluxling.remote.json`, and (with `FLUXLING_REMOTE_DEFAULT=1`) the
  CoreELEC box `10.0.0.246`.
- Remote file reads are capped at 60 KB (`MAX_REMOTE_BYTES`) so a huge file
  doesn't flood the model context.

### Known limits

- **argv budget**: file contents are embedded in the transform script's
  environment, so transforming many/large files in one call hits `E2BIG`
  (errno -7). Batch 2–3 files per `transform` invocation — or run each batch
  as a background process and collect after.
- `--trio` only activates when at least one `--file` is passed (route-trace
  runs against the first file's directory); argos recall rides along with it.

## Architecture

```
fluxling
├── bin/fluxling.ts          # CLI entrypoint (transform, smell, docs-organize, race, rig)
├── src/                     # transform backend
└── (delegates)              # patchling (transform), code-racer (race), rig
```

The transform routes through `rhodochrosite :25193` (router key from
`~/.tau/router.key` or `PATCHLING_ROUTER_KEY`), model `qwen3.6-35b` (bare id —
prefixed ids 404 on :25193, anomaly #38).

## Awareness (trio + argos)

- **trio** (`--trio`): embeds `searchRoutes` route-trace (dispatch table +
  handlers) into the diff prompt — the model knows the exact code to modify.
- **argos**: queries the `pens-corpus` semantic index (`:25251`) for the goal
  — the model sees the estate's docs/products context.

## The 5-times rule

Any code pattern used 5+ times becomes a permanent modular helper. fluxling
itself is the model: `hestia-ssh` (the sshpass helper), `hestia-shot` (the
screenshot tool), `device-shot` (multi-device capture) all live in
`pens/estate/products/estate-ops/` and are entrypoint'd.

## License

MIT. See [LICENSE](LICENSE).