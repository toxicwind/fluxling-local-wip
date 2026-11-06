// Live verification for fluxling tool-retrieval. This is the REAL coverage
// gate (per estate doctrine: .test.ts proves math, .live.ts proves it works
// against the live bge-m3 lane). Run: bun test/tool-retrieval.live.ts
//
// Verifies: (1) bge-m3 embed returns 1024-dim, (2) retrieval ranks a real
// tool catalog correctly against a live query, (3) embedCatalog fills
// embeddings. Requires FREEINFERENCE_API_KEY.

import { embed, embedCatalog, retrieveRelevantTools } from "../src/tool-retrieval"

let failures = 0
const pass = (m: string) => console.log(`  ✓ ${m}`)
const fail = (m: string) => {
  failures++
  console.log(`  ✗ ${m}`)
}

const catalog = [
  { id: "bash", description: "run shell commands in a terminal" },
  { id: "read", description: "read a file from the filesystem" },
  { id: "grep", description: "search file contents with a regex" },
  { id: "github", description: "create issues and pull requests on GitHub" },
  { id: "docker", description: "manage containers and images" },
]

async function main() {
  console.log("=== fluxling tool-retrieval live verification ===\n")

  // 1. embed returns 1024-dim
  try {
    const emb = await embed("read the source file")
    if (emb.length === 1024) pass(`bge-m3 embed returns 1024-dim`)
    else fail(`bge-m3 embed returned ${emb.length}-dim (expected 1024)`)
  } catch (e: any) {
    fail(`bge-m3 embed failed: ${e.message}`)
    process.exit(1)
  }

  // 2. embedCatalog fills embeddings
  try {
    const filled = await embedCatalog(catalog)
    const all = filled.every((t) => t.embedding && t.embedding.length === 1024)
    if (all) pass(`embedCatalog filled ${filled.length} tool embeddings (1024d)`)
    else fail(`embedCatalog left some tools without 1024d embeddings`)
  } catch (e: any) {
    fail(`embedCatalog failed: ${e.message}`)
  }

  // 3. retrieval ranks a file-read query toward file tools
  try {
    const filled = await embedCatalog(catalog)
    const result = await retrieveRelevantTools("read the source file from disk", filled, { topK: 3 })
    const ids = result.map((r) => r.tool.id)
    if (ids[0] === "read" || ids[0] === "grep") pass(`query ranked file tools first: ${ids.join(", ")}`)
    else fail(`query ranked ${ids.join(", ")} first (expected read/grep)`)
  } catch (e: any) {
    fail(`retrieval failed: ${e.message}`)
  }

  // 4. retrieval ranks a git query toward github
  try {
    const filled = await embedCatalog(catalog)
    const result = await retrieveRelevantTools("open a pull request", filled, { topK: 2 })
    const ids = result.map((r) => r.tool.id)
    if (ids.includes("github")) pass(`git query ranked github: ${ids.join(", ")}`)
    else fail(`git query ranked ${ids.join(", ")} (expected github in top-2)`)
  } catch (e: any) {
    fail(`git retrieval failed: ${e.message}`)
  }

  console.log(`\n=== ${failures === 0 ? "ALL PASS" : `${failures} FAILURE(S)`} ===`)
  process.exit(failures === 0 ? 0 : 1)
}

await main()
