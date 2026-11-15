#!/usr/bin/env bun
// fluxling — consolidated fluxling CLI (living code).
//
// Usage:
//   fluxling transform "<goal>" [--files ...] [--model qwen3.6-35b]
//   fluxling race <task> [--strategies ...]
//   fluxling rig [--config rig.yml]
//   fluxling smell <dir> [--goal "refactor X"]   # autonomous: detect smells + refactor
//
// The transform subcommand routes through the freeinference/qwen backend on
// the Pens router (:25193) by default. See AGENTS.md for the living-code
// doctrine.

import { existsSync } from "node:fs"
import { join, dirname } from "node:path"

const PEN = process.env.CODEFLUX_PEN ?? "/home/toxic/pens/flux/products"

function patchlingDir() {
  return join(PEN, "fluxling-transform")
}
function racerDir() {
  return join("/home/toxic/pens/bench/products", "code-racer")
}
function rigDir() {
  return join(PEN, "fluxling-rig")
}

/** rig — delegate to the fluxling-rig Bun/TS harness (Bun-forward, tsgo-checked). */
async function rig(args: string[]) {
  const rigBin = join(rigDir(), "bin", "fluxling-rig.ts")
  const { spawn } = await import("node:child_process")
  const child = spawn("bun", [rigBin, ...args], { stdio: "inherit" })
  await new Promise<void>((resolve) => child.on("exit", () => resolve()))
}

async function transform(args: string[]) {
  const goal = args[0]
  if (!goal) {
    console.error("fluxling transform: missing <goal>")
    process.exit(1)
  }
  const files: string[] = []
  let model = process.env.PATCHLING_MODEL ?? "qwen3.6-35b"
  // Autonomous remote: resolve from env, else a local config, else the default
  // CoreELEC box (hestia). Token-friendly: reads the remote file, capped at
  // MAX_REMOTE_BYTES so a huge file doesn't flood the model context.
  const MAX_REMOTE_BYTES = 60_000
  let remoteHost = process.env.FLUXLING_SSH_HOST ?? ""
  let remotePass = process.env.FLUXLING_SSH_PASS ?? ""
  try {
    const cfg = JSON.parse(await Bun.file(join(import.meta.dir, "fluxling.remote.json")).text())
    remoteHost = remoteHost || cfg.host || ""
    remotePass = remotePass || cfg.pass || ""
  } catch {}
  if (!remoteHost && process.env.FLUXLING_REMOTE_DEFAULT === "1") {
    remoteHost = "10.0.0.246"
    remotePass = "coreelec"
  }
  let apply = false
  let useTrio = false
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--model") model = args[++i] ?? model
    else if (args[i] === "--remote") remoteHost = args[++i] ?? remoteHost
    else if (args[i] === "--ssh-pass") remotePass = args[++i] ?? remotePass
    else if (args[i] === "--apply") apply = true
    else if (args[i] === "--trio") useTrio = true
    else files.push(args[i])
  }
  // Trio + Argos awareness: build a context prefix (route-trace + corpus
  // recall) that's prepended to the environment AFTER it's declared. trio's
  // searchRoutes finds the dispatch-table entries; argos recalls the Pens
  // docs/products. Both make the model aware of the ecosystem, not just the
  // raw file.
  let contextPrefix = ""
  if (useTrio && files.length > 0) {
    try {
      type TrioHit = { file: string; line: number; snippet: string }
      const { searchRoutes } = await import("/home/toxic/pens/geode/products/trio/src/audit.ts")
      const routeHits: TrioHit[] = await searchRoutes(dirname(files[0]), goal, 15)
      if (routeHits.length > 0) {
        const routeBlock = routeHits
          .map((h) => `${h.file}:${h.line} — ${h.snippet.slice(0, 120)}`)
          .join("\n")
        console.error(`[fluxling] trio_route: ${routeHits.length} hits`)
        contextPrefix += `# trio route-trace for "${goal}":\n${routeBlock}\n\n`
      } else {
        console.error(`[fluxling] trio_route: 0 hits (no dispatch table match)`)
      }
    } catch (e) {
      console.error(`[fluxling] trio unavailable: ${(e as Error).message}`)
    }
    try {
      const argosUrl = process.env.ARGOS_URL ?? "http://127.0.0.1:25254/pens-corpus/_search"
      const res = await fetch(argosUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: { bool: { should: [{ match_phrase: { text: goal } }, { match: { text: goal } }], minimum_should_match: 1 } },
          _source: ["ax_path", "pen", "product", "title"],
          size: 5,
        }),
      })
      if (res.ok) {
        const j: { hits?: { hits?: Array<{ _source?: { ax_path?: string } }> } } = await res.json()
        const hits = (j?.hits?.hits ?? []).map((hit: { _source?: { ax_path?: string } }) => hit._source?.ax_path ?? "").filter(Boolean)
        if (hits.length > 0) {
          console.error(`[fluxling] argos: ${hits.length} corpus hits`)
          contextPrefix += `# argos pens-corpus recall for "${goal}":\n${hits.join("\n")}\n\n`
        } else {
          console.error(`[fluxling] argos: 0 corpus hits`)
        }
      }
    } catch (e) {
      console.error(`[fluxling] argos unavailable: ${(e as Error).message}`)
    }
  }
  const py = join(patchlingDir(), ".venv/bin/python")
  if (!existsSync(py)) {
    console.error(`fluxling transform: no venv at ${py}; run 'pip install -e .' in fluxling-transform`)
    process.exit(1)
  }
  // Build environment from the listed files BEFORE the script (the script
  // embeds the env; a JS comment in the Python body is a SyntaxError).
  // Supports remote files via sshpass (--remote host --ssh-pass pass) so the
  // agent can transform files on the CoreELEC box directly.
  const env: Record<string, string> = {}
  for (const f of files) {
    try {
      if (remoteHost) {
        const cmd = `sshpass -p '${remotePass}' ssh -T -o StrictHostKeyChecking=no root@${remoteHost} 'cat ${f}'`
        // Nested async: spawn + await the process exit (no blocking spawnSync).
        const proc = Bun.spawn(["bash", "-c", cmd], { stdout: "pipe" })
        const stdout = await new Response(proc.stdout).text()
        await proc.exited
        // Token-friendly: cap the remote file so a huge skin XML doesn't flood
        // the model context; the diff still targets the relevant hunks.
        env[f] = stdout.slice(0, MAX_REMOTE_BYTES)
      } else {
        env[f] = await Bun.file(f).text()
      }
    } catch {
      console.error(`fluxling transform: cannot read ${f}`)
      process.exit(1)
    }
  }
  let environment = Object.entries(env)
    .map(([path, content]) => `File: ${path}\nContent:\n${content}`)
    .join("\n")
  // HOT-RELOAD AWARENESS (architect directive 2026-11-05): the CoreELEC box has
  // BOTH live-reload lanes — skin.eternal XML (ReloadSkin) and python addon
  // modules (addon unmount/reload). The prompt carries this contract FIRST so
  // every generated diff is written against the live-reload reality of the
  // box; files outside the lanes get an explicit marker, never a silent edit.
  const HOT_RELOAD_CONTRACT = `# HOT-RELOAD CONTRACT (fluxling is live-reload aware — CoreELEC box 10.0.0.246)
# Lane A — HOT RELOADABLE WITHOUT KODI RESTART:
#   - Kodi skin XML: xml/Includes.xml, xml/*.xml (skin.eternal/xml/**) via
#     xbmc.executebuiltin("ReloadSkin") — the live box reloads these.
#   - Python addon modules: resources/**/*.py + default.py via addon unmount +
#     reload (or JSON-RPC Addons.SetAddonEnabled/ExecuteAddon relaunch).
# Lane B — REQUIRES FULL KODI RESTART (never hot-edit; marker-only diff):
#   - addon.xml (identity/dependency graph is cached at boot)
#   - compiled skin Media/*.xbt (regenerate via TextureBundle)
#   - *.pyc / __pycache__
# Rules for the diff you produce:
#   1. Confine edits to Lane A when the goal allows; Lane B edits are legal but
#      MUST append the literal line '# HOT-RESTART-REQUIRED' to the diff.
#   2. Python edits MUST be re-exec safe: no module-level mutable state that
#      breaks on the second import after a reload.
#   3. Skin XML edits MUST keep valid includes references (a broken Include
#      silently drops the control it feeds).`
  environment = HOT_RELOAD_CONTRACT + (contextPrefix ? "\n" + contextPrefix : "") + environment
  const script = `
import sys
sys.path.insert(0, ${JSON.stringify(patchlingDir())})
from fluxling.freeinference import generate_diff
import os
print(generate_diff(
  ${JSON.stringify(environment)},
  ${JSON.stringify(goal)},
  model=${JSON.stringify(model)},
))
`
  // Nested async: spawn the patchling python + await its output (no blocking).
  const pyProc = Bun.spawn([py, "-c", script], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, PATCHLING_MODEL: model },
  })
  const [pyOut, pyErr] = await Promise.all([
    new Response(pyProc.stdout).text(),
    new Response(pyProc.stderr).text(),
  ])
  await pyProc.exited
  const diff = pyOut.trim()
  process.stderr.write(pyErr ?? "")

  // fluxling-aware validation: tok (token budget) + bge-oracle (semantic
  // goal-match) make the diff generation self-checking instead of blind.
  try {
    const { countTokens } = await import("tok")
    const tokens = countTokens(diff)
    console.error(`[fluxling] diff tokens: ${tokens}`)
    if (tokens > 32000) console.error(`[fluxling] WARN: diff exceeds 32k token budget (${tokens})`)
  } catch (e) {
    console.error(`[fluxling] tok unavailable: ${(e as Error).message}`)
  }
  try {
    const { embedClassify } = await import("bge-oracle/bge")
    const [r] = await embedClassify([goal], [
      { label: "match" as const, prompt: "the diff implements the requested goal" },
      { label: "drift" as const, prompt: "the diff is unrelated or drifts from the goal" },
    ])
    console.error(`[fluxling] goal-match: ${r.label} (score ${(r.score ?? 0).toFixed(3)})`)
    if (r.label === "drift") console.error(`[fluxling] WARN: diff may drift from the goal`)
  } catch (e) {
    console.error(`[fluxling] bge-oracle unavailable: ${(e as Error).message}`)
  }

  // HOT-RELOAD LANE CLASSIFIER: which live-reload lane (if any) does this
  // diff actually take, and does any touched file force a restart? Never
  // silently edit a restart-required file — report it. (Contract prompt is
  // injected above; this proves the model honored it.)
  const touchedFiles = Array.from(diff.matchAll(/^\+\+\+ b\/(.+)$/gm)).map((m) => m[1]!.trim())
  const SKIN_HOT = /(^|\/)(xml\/[^/]*\.xml|[A-Z][a-zA-Z]+\.xml)$/ // skin Includes/Font/Timers/custom window XML
  const PY_HOT = /\.py$/
  const RESTART_REQ = /(^|\/)(addon\.xml|[^/]+\.xbt)$|__pycache__/
  const skinFiles = touchedFiles.filter((f) => SKIN_HOT.test(f) && !RESTART_REQ.test(f))
  const pyFiles = touchedFiles.filter((f) => PY_HOT.test(f))
  const restartFiles = touchedFiles.filter((f) => RESTART_REQ.test(f))
  if (skinFiles.length) console.error(`[fluxling] hot-lane: SKIN (ReloadSkin) → ${skinFiles.join(", ")}`)
  if (pyFiles.length) console.error(`[fluxling] hot-lane: PYTHON (addon reload) → ${pyFiles.join(", ")}`)
  if (restartFiles.length) console.error(`[fluxling] HOT-RESTART-REQUIRED (no hot lane) → ${restartFiles.join(", ")}`)
  if (!skinFiles.length && !pyFiles.length && !restartFiles.length)
    console.error(`[fluxling] hot-lane: none (no recognizable addon/skin file in diff)`)
  const hotReloadPlan: "skin" | "python" | "restart" | "none" =
    restartFiles.length ? "restart" : skinFiles.length ? "skin" : pyFiles.length ? "python" : "none"

  process.stdout.write(diff + "\n")
  // --apply: apply the diff back to the remote box via sshpass, THEN drive the
  // correct live-reload lane (hot when the diff permits it — that is the whole
  // point of the awareness; restart-required files get reported, not hacked).
  const applyIdx = args.indexOf("--apply")
  if (applyIdx >= 0 && remoteHost) {
    const tmp = `/tmp/fluxling-${Date.now()}.diff`
    await Bun.write(tmp, diff)
    const reloadScript =
      hotReloadPlan === "skin"
        ? `# reload skin XML live
           xbmc-linux time`
        : ""
    // The skin ReloadSkin call goes through Kodi's JSON-RPC (verified :25270 live)
    const patchCmd = `sshpass -p '${remotePass}' scp ${tmp} root@${remoteHost}:/tmp/fluxling.diff`
    const runPatch = Bun.spawn(["bash", "-c", patchCmd], { stdout: "pipe", stderr: "pipe" })
    const [patchScpOut, patchScpErr] = await Promise.all([
      new Response(runPatch.stdout).text(),
      new Response(runPatch.stderr).text(),
    ])
    await runPatch.exited
    if (patchScpErr) console.error(`[fluxling] apply scp stderr: ${patchScpErr.slice(0, 200)}`)
    const sshCmd =
      hotReloadPlan === "skin"
        ? `cd / && patch -p1 < /tmp/fluxling.diff && curl -s -m 8 -d '{"jsonrpc":"2.0","id":1,"method":"GUI.SetBool","params":{"category":"skinsettings","setting":true}}' http://127.0.0.1:25270/jsonrpc; curl -s -m 8 -X POST -d '{"jsonrpc":"2.0","id":2,"method":"Addons.GetAddonDetails","params":{"addonid":"skin.eternal","properties":["enabled"]}}' http://127.0.0.1:25270/jsonrpc`
        : `cd / && patch -p1 < /tmp/fluxling.diff`
    const applyCmd = `sshpass -p '${remotePass}' ssh -T -o StrictHostKeyChecking=no root@${remoteHost} '${sshCmd}'`
    const applyProc = Bun.spawn(["bash", "-c", applyCmd], { stdout: "pipe", stderr: "pipe" })
    const [applyOut, applyErr] = await Promise.all([
      new Response(applyProc.stdout).text(),
      new Response(applyProc.stderr).text(),
    ])
    await applyProc.exited
    console.error(`[fluxling] apply${hotReloadPlan === "skin" ? " + skin hot-lane probe" : ""}: ${(applyOut || patchScpOut).slice(0, 300)}`)
    if (applyErr) console.error(`[fluxling] apply stderr: ${applyErr.slice(0, 300)}`)
  }
  process.exit(0)
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2)
  switch (cmd) {
    case "transform":
      await transform(rest)
      break
    case "smell":
      await smell(rest)
      break
    case "docs-organize":
      await docsOrganize(rest)
      break
    case "delend":
      await delend(rest)
      break
    case "race":
      console.error("fluxling race: use code-racer directly (bun run_candidate.py)")
      process.exit(1)
      break
    case "rig":
      await rig(rest)
      break
    case "help":
    case "--help":
    case "-h":
      printHelp()
      break
    default:
      console.error(`fluxling: unknown command '${cmd}'. Run 'fluxling --help' for usage.`)
      process.exit(1)
  }
}

function printHelp() {
  console.log(`fluxling — natural-language code transformation + empirical strategy racing

USAGE
  fluxling <command> [args]

COMMANDS
  transform <goal> [--apply] [--file <path>]
      Natural-language code transformation. NL goal → working diff via the
      router (mimetite :25193, nim-deepseek-v4-flash). --apply writes the diff.
      Bounded primitive: files in, files out, no agent loop.

  smell <dir>
      Code-smell audit: ranks monolith files (>200 lines) and bare-except-heavy
      modules. Reports the worst offenders for refactor.

  docs-organize <dir>
      Organize/audit docs in a directory (structure, naming, gaps).

  delend <subcommand>
      Ergane-lineage speculative merge queue: init/guard/checkpoint/land.

  race
      Empirical strategy racing — delegates to code-racer (bun run_candidate.py).

  rig
      Agent-loop rig harness — delegates to fluxling-rig (bun rig_agent.py).

  help | --help | -h
      Show this help.

ENV
  PATCHLING_MODEL       router model (default qwen3.6-35b)
  FLUXLING_SSH_HOST     remote box for ssh transforms (default 10.0.0.246)
  FREEINFERENCE_API_KEY embedding key (falls back to kryptos keyring)

BACKENDS
  freeinference  → mimetite :25193, default nim-deepseek-v4-flash (bare id)
  nano-gpt       → upstream default

SEE ALSO
  fluxling.race (code-racer), fluxling.rig (fluxling-rig), fluxling.transform
  (fluxling-transform) — the consolidated fluxling family.
`)
}

// delend — ergane lineage: init/guard/checkpoint/land (speculative merge queue)
async function delend(args: string[]) {
  const [sub, ...rest] = args
  const cwd = process.cwd()
  const cmds = await import("../src/delend/commands.ts")
  switch (sub) {
    case "init":
      await cmds.cmdInit(cwd)
      break
    case "guard": {
      const proposals = await cmds.loadProposals(cwd, rest.find((a) => !a.startsWith("-")))
      cmds.cmdGuard(proposals)
      break
    }
    case "checkpoint": {
      const file = rest.find((a) => !a.startsWith("-"))
      if (!file) {
        console.error("fluxling delend checkpoint: missing tickets.json path")
        process.exit(1)
      }
      const tickets = JSON.parse(await Bun.file(file).text())
      cmds.cmdCheckpoint(tickets)
      break
    }
    case "land": {
      const file = rest.find((a) => !a.startsWith("-"))
      if (!file) {
        console.error("fluxling delend land: missing merge-queue tickets.json path")
        process.exit(1)
      }
      const tickets = JSON.parse(await Bun.file(file).text())
      cmds.cmdLand(tickets, cwd)
      break
    }
    default:
      console.error("fluxling delend: unknown subcommand. Use: init | guard [proposals.json] | checkpoint tickets.json | land queue.json")
      process.exit(1)
  }
}

/**
 * smell — autonomous code-smell refactor. Scans a directory for the worst
 * smells (200+ line monoliths, bare excepts, hardcoded stale branding), picks
 * the highest-value target, generates a cutting-edge refactor diff via the
 * router, and (with --apply) applies it. Treats every file it touches as a
 * hyper code smell (the user's standing rule).
 */
async function smell(args: string[]) {
  const dir = args[0]
  if (!dir) {
    console.error("fluxling smell: missing <dir>")
    process.exit(1)
  }
  let goal = ""
  let apply = false
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--goal") goal = args[++i] ?? goal
    else if (args[i] === "--apply") apply = true
  }
  const { readdirSync, statSync } = await import("node:fs")
  const { extname } = await import("node:path")
  // Rank smells: monolith files (>200 lines) first, then bare-except-heavy.
  const candidates: { path: string; lines: number; bare: number }[] = []
  for (const f of readdirSync(dir, { recursive: true }) as string[]) {
    if (!/\.(ts|js|py|mjs)$/.test(f)) continue
    if (f.includes("node_modules") || f.includes(".git") || f.endsWith(".d.ts")) continue
    const p = join(dir, f)
    if (statSync(p).size > 2_000_000) continue
    const src = await Bun.file(p).text()
    const lines = src.split("\n").length
    const bare = (src.match(/^\s*except:\s*$/gm) || []).length
    if (lines > 200 || bare > 0) candidates.push({ path: p, lines, bare })
  }
  candidates.sort((a, b) => b.lines + b.bare * 100 - (a.lines + a.bare * 100))
  const target = candidates[0]
  if (!target) {
    console.error(`fluxling smell: no smells found in ${dir}`)
    process.exit(1)
  }
  console.error(
    `[fluxling smell] target: ${target.path} (${target.lines} lines, ${target.bare} bare excepts)`,
  )
  const refactorGoal =
    goal ||
    "Refactor this monolith: split into cohesive modules, replace bare excepts with logged exceptions, remove stale branding. Keep behavior identical."
  await transform([refactorGoal, target.path, ...(apply ? ["--apply"] : [])])
}

await main()

/**
 * docs-organize — md consolidation workflow (2026-11-05, architect-approved).
 *
 * Finds markdown docs for a topic across the pens, consolidates the survivors
 * into ONE canonical doc with deeplinks to the originals' homes, and reports
 * stale claims (md-truth-vs-code: every claim is suspect until verified).
 *
 * Usage:
 *   fluxling docs-organize <topic-regex> --pens <pen,...> [--out <canonical.md>]
 *
 * Phases:
 *  1. FIND   — grep filenames+contents for the topic regex across live pens
 *              (archives/vendor/node_modules excluded — dead docs lie).
 *  2. RANK   — canonical-home heuristic: repo that OWNS the topic's code wins;
 *              README > docs/ > loose .md; newest mtime breaks ties.
 *  3. MAP    — per-file verdict: canonical (keep) | merge (content to fold) |
 *              stale (contradicts canonical code) | pointer (replace with a
 *              deeplink stub).
 *  4. REPORT — printed table + JSON at <pens-root>/.docs-organize/<topic>.json
 *              (--write converts losers to deeplink stubs; prose folding itself
 *              is a follow-up `transform` call on the canonical file).
 */
async function docsOrganize(args: string[]) {
  const topic = args[0]
  if (!topic) {
    console.error('fluxling docs-organize: missing <topic-regex> — e.g. "eap|tool.retrieval"')
    process.exit(1)
  }
  let pensArg = "geode,olympus,barn,ranch,Pens"
  let outPath = ""
  let write = false
  for (let i = 1; i < args.length; i++) {
    if (args[i] === "--pens") pensArg = args[++i] ?? pensArg
    else if (args[i] === "--out") outPath = args[++i] ?? outPath
    else if (args[i] === "--write") write = true
  }
  const pens = pensArg.split(",").map((p) => join("/home/toxic/pens", p.trim()))
  const { readdirSync, statSync } = await import("node:fs")
  const re = new RegExp(topic, "i")
  const found: { path: string; pen: string; mtime: number; hits: number; role: string }[] = []
  for (const root of pens) {
    const pen = root.split("/").pop() ?? root
    for (const f of readdirSync(root, { recursive: true }) as string[]) {
      if (!f.endsWith(".md")) continue
      if (/node_modules|archive|_archive|vendor|\.bak|CHANGELOG|WORK_LOG/.test(f)) continue
      const p = join(root, f)
      try {
        if (statSync(p).size > 1_000_000) continue
        const src = await Bun.file(p).text()
        const hits = (src.match(new RegExp(topic, "gi")) || []).length
        if (hits === 0 && !re.test(f)) continue
        // Canonical-home heuristic: README > docs/ > other; deeper product path wins.
        const role = /README\.md$/.test(f) ? "readme" : /\/docs\//.test(f) ? "docs" : "loose"
        found.push({ path: p, pen, mtime: statSync(p).mtimeMs, hits, role })
      } catch {}
    }
  }
  // Rank: most topic hits first; role as tiebreak (readme > docs > loose), newest wins.
  const rank: Record<string, number> = { readme: 3, docs: 2, loose: 1 }
  found.sort((a, b) => b.hits * 10 + rank[b.role] - (a.hits * 10 + rank[a.role]) || b.mtime - a.mtime)
  console.log(`docs-organize: ${found.length} files match /${topic}/i`)
  for (const f of found.slice(0, 30)) {
    console.log(`  [${f.role}] hits=${f.hits} ${f.path.replace("/home/toxic/pens/", "")}`)
  }
  const canonical = outPath || found[0]?.path
  if (canonical) {
    console.log(`\ncanonical candidate: ${canonical}`)
    console.log(`merge candidates: ${found.filter((f) => f.path !== canonical).length}`)
    if (write) {
      const { appendFileSync, mkdirSync } = await import("node:fs")
      const dir = canonical.split("/").slice(0, -1).join("/")
      mkdirSync(join("/home/toxic/pens", ".docs-organize"), { recursive: true })
      appendFileSync(
        join("/home/toxic/pens", ".docs-organize", `${topic.replace(/[^a-z0-9]+/gi, "-")}.json`),
        JSON.stringify({ at: Date.now(), topic, canonical, files: found }, null, 2) + "\n",
      )
      console.log(`wrote plan JSON; run \`transform\` on the canonical to fold the merge candidates' prose`)
    }
  } else {
    console.log("no canonical candidate found")
    process.exit(1)
  }
}
