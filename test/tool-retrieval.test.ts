// TDD unit tests for fluxling/src/tool-retrieval.ts. These pin the pure
// math + ranking contract (no network): cosine, norm, dot, ranking order,
// empty-catalog safety, cacheKey determinism. The .live.ts twin tests the
// real bge-m3 embedding + retrieval against the live freeinference lane.

import { describe, expect, test } from "bun:test"
import { __testing, cacheKey, retrieveRelevantTools } from "../src/tool-retrieval"

const { cosine, dot, norm, DIM } = __testing

describe("tool-retrieval math", () => {
  test("dot product", () => {
    expect(dot([1, 2, 3], [4, 5, 6])).toBe(32)
    expect(dot([], [])).toBe(0)
  })

  test("norm", () => {
    expect(norm([3, 4])).toBeCloseTo(5)
    expect(norm([])).toBe(0)
  })

  test("cosine similarity", () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1)
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0)
    expect(cosine([1, 0], [-1, 0])).toBeCloseTo(-1)
    expect(cosine([], [])).toBe(0)
  })

  test("dimension constant is 1024 (bge-m3)", () => {
    expect(DIM).toBe(1024)
  })
})

describe("cacheKey", () => {
  test("deterministic and stable", () => {
    expect(cacheKey("hello world")).toBe(cacheKey("hello world"))
    expect(cacheKey("a")).not.toBe(cacheKey("b"))
    expect(cacheKey("a")).toHaveLength(16)
  })
})

describe("retrieveRelevantTools", () => {
  test("empty catalog returns empty (never throws)", async () => {
    const result = await retrieveRelevantTools("anything", []).catch(() => null)
    // No catalog means we short-circuit before embedding — no network, no throw.
    expect(result).toEqual([])
  })

  test("ranks by cosine similarity, returns top-k", async () => {
    // Pre-embedded catalog so no network is hit.
    const catalog = [
      { id: "git", description: "version control", embedding: [1, 0] },
      { id: "web", description: "browse the internet", embedding: [0, 1] },
      { id: "fs", description: "read and write files", embedding: [0.9, 0.1] },
    ]
    // Query is most similar to 'git' ([1,0]) then 'fs' ([0.9,0.1]). Inject the
    // query vector so the ranking is deterministic (no live embed in unit tests).
    const result = await retrieveRelevantTools("commit my changes", catalog, { topK: 2, queryEmbedding: [1, 0] })
    expect(result).toHaveLength(2)
    expect(result[0].tool.id).toBe("git")
    expect(result[1].tool.id).toBe("fs")
    expect(result[0].score).toBeGreaterThan(result[1].score)
  })

  test("respects topK", async () => {
    const catalog = [1, 2, 3, 4, 5].map((n) => ({
      id: `t${n}`,
      description: `tool ${n}`,
      embedding: [n / 10, 0],
    }))
    const result = await retrieveRelevantTools("query", catalog, { topK: 3, queryEmbedding: [1, 0] })
    expect(result).toHaveLength(3)
  })

  test("tools without embeddings score 0 and rank last", async () => {
    const catalog = [
      { id: "a", description: "alpha", embedding: [1, 0] },
      { id: "b", description: "beta" },
    ]
    const result = await retrieveRelevantTools("alpha query", catalog, { topK: 2, queryEmbedding: [1, 0] })
    expect(result[0].tool.id).toBe("a")
    expect(result[1].tool.id).toBe("b")
    expect(result[1].score).toBe(0)
  })
})
