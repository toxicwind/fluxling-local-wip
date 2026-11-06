// fluxling tool-retrieval: pre-tool-call hook that uses bge-m3 to retrieve
// likely-relevant tools from the incoming message. Living code (see AGENTS.md).
//
// This is the shared primitive both tau and kappa hook into: before a tool
// call, embed the incoming message and rank the gateway tool catalog by cosine
// similarity against pre-embedded tool descriptions, returning the top-k.

import { createHash } from "node:crypto"

// --- bge-m3 embedding client (freeinference lane) ---
const DEFAULT_EMBED_URL = "https://freeinference.org/v1/embeddings"
const DEFAULT_MODEL = "bge-m3"
const DIM = 1024

export type EmbedOptions = {
  apiKey?: string
  url?: string
  model?: string
}

export async function embed(text: string, opts: EmbedOptions = {}): Promise<number[]> {
  const apiKey = opts.apiKey ?? process.env.FREEINFERENCE_API_KEY ?? (await resolveFreeInferenceKey())
  if (!apiKey) throw new Error("embed: FREEINFERENCE_API_KEY not set")
  const res = await fetch(opts.url ?? DEFAULT_EMBED_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model: opts.model ?? DEFAULT_MODEL, input: [text] }),
  })
  if (!res.ok) throw new Error(`embed: HTTP ${res.status}`)
  const doc = (await res.json()) as { data?: Array<{ embedding?: number[] }> }
  const emb = doc.data?.[0]?.embedding
  if (!emb || emb.length === 0) throw new Error("embed: empty embedding")
  return emb
}

/**
 * Resolve FREEINFERENCE_API_KEY from the kryptos keyring (estate SSOT) when
 * the process env doesn't carry it. kryptos env emits shell-quoted KEY='value'.
 */
async function resolveFreeInferenceKey(): Promise<string | undefined> {
  try {
    const { execFile } = await import("node:child_process")
    const value = await new Promise<string | undefined>((resolve) => {
      execFile("kryptos", ["--json", "get", "FREEINFERENCE_API_KEY", "--no-fuzzy"], { timeout: 8000 }, (err, stdout) => {
        if (err) return resolve(undefined)
        try {
          const parsed = JSON.parse(stdout)
          const secret = parsed?.secret ?? parsed?.value ?? parsed
          resolve(typeof secret === "string" && secret ? secret : undefined)
        } catch {
          resolve(undefined)
        }
      })
    })
    return value
  } catch {
    return undefined
  }
}

// --- tool catalog + retrieval ---
export type ToolDef = {
  id: string
  description: string
  embedding?: number[]
}

export type ToolCatalog = ToolDef[]

export function dot(a: number[], b: number[]): number {
  let s = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) s += a[i] * b[i]
  return s
}

export function norm(v: number[]): number {
  return Math.sqrt(dot(v, v))
}

export function cosine(a: number[], b: number[]): number {
  const na = norm(a)
  const nb = norm(b)
  if (na === 0 || nb === 0) return 0
  return dot(a, b) / (na * nb)
}

/**
 * Embed every tool description in the catalog (idempotent: skips already-
 * embedded entries). Returns a new catalog with embeddings filled in.
 */
export async function embedCatalog(catalog: ToolCatalog, opts: EmbedOptions = {}): Promise<ToolCatalog> {
  const out: ToolCatalog = []
  for (const tool of catalog) {
    if (tool.embedding && tool.embedding.length > 0) {
      out.push(tool)
      continue
    }
    const embedding = await embed(tool.description, opts)
    out.push({ ...tool, embedding })
  }
  return out
}

/**
 * Rank the catalog by cosine similarity to the query message. Returns the
 * top-k tools with scores, descending. Never throws on empty catalog.
 */
export async function retrieveRelevantTools(
  message: string,
  catalog: ToolCatalog,
  opts: { topK?: number; embedOptions?: EmbedOptions; queryEmbedding?: number[] } = {},
): Promise<Array<{ tool: ToolDef; score: number }>> {
  const topK = opts.topK ?? 5
  if (catalog.length === 0) return []
  // Allow tests (and callers that already have the query vector) to inject a
  // pre-computed embedding; otherwise embed the message live.
  const query = opts.queryEmbedding ?? (await embed(message, opts.embedOptions))
  const ranked = catalog
    .map((tool) => {
      if (!tool.embedding || tool.embedding.length === 0) return { tool, score: 0 }
      return { tool, score: cosine(query, tool.embedding) }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, topK)
  return ranked
}

/**
 * Deterministic cache key for a tool description (for persisting embeddings
 * across runs without re-hitting the provider).
 */
export function cacheKey(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16)
}

export const __testing = { DIM, cosine, dot, norm }
