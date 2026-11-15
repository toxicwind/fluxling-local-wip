#!/usr/bin/env bun
/**
 * fluxling-mcp — MCP server exposing fluxling's agent-runner + transform tools.
 *
 * Makes fluxling a first-class MCP citizen (like the Pens's other products):
 * agents call `fluxling_transform` / `fluxling_smell` / `fluxling_rig` via the
 * gateway instead of shelling out. Uses the @modelcontextprotocol/sdk.
 *
 * Usage:
 *   bun mcp/server.ts                          # stdio (for the gateway)
 *   bun mcp/server.ts --port 25130             # HTTP (streamable)
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js"
import { z } from "zod"
import { spawnSync } from "node:child_process"

const FLUXLING = "/home/toxic/pens/flux/products/fluxling/bin/fluxling.ts"
const server = new McpServer({ name: "fluxling", version: "0.1.0" })

server.tool(
  "fluxling_transform",
  "Generate a code diff for a natural-language goal via the mimetite router. Optionally trio/argos-aware (--trio) and SSH-native (--remote/--ssh-pass).",
  {
    goal: z.string().describe("The natural-language transformation goal"),
    files: z.array(z.string()).describe("Files to transform (local paths or remote box paths)"),
    trio: z.boolean().optional().describe("Embed trio route-trace + argos corpus recall in the prompt"),
    remote: z.string().optional().describe("Remote host (e.g. 10.0.0.246) for SSH transforms"),
    sshPass: z.string().optional().describe("SSH password for the remote host"),
  },
  async ({ goal, files, trio, remote, sshPass }) => {
    const args = ["transform", goal, ...files]
    if (trio) args.push("--trio")
    if (remote) args.push("--remote", remote)
    if (sshPass) args.push("--ssh-pass", sshPass)
    const res = spawnSync("bun", [FLUXLING, ...args], { encoding: "utf8", timeout: 120_000 })
    return {
      content: [{ type: "text", text: (res.stdout ?? "").slice(0, 60000) }],
    }
  },
)

server.tool(
  "fluxling_smell",
  "Detect + refactor the worst code smells (200+ line monoliths, bare excepts) in a directory.",
  {
    dir: z.string().describe("Directory to scan for code smells"),
    goal: z.string().optional().describe("Custom refactor goal"),
    apply: z.boolean().optional().describe("Apply the refactor diff"),
  },
  async ({ dir, goal, apply }) => {
    const args = ["smell", dir]
    if (goal) args.push("--goal", goal)
    if (apply) args.push("--apply")
    const res = spawnSync("bun", [FLUXLING, ...args], { encoding: "utf8", timeout: 120_000 })
    return {
      content: [{ type: "text", text: (res.stdout ?? "").slice(0, 60000) }],
    }
  },
)


server.tool(
  "fluxling_rig",
  "Run the fluxling agent-loop rig harness (attempt → verify → outbox) once or as a serve loop.",
  {
    once: z.boolean().optional().describe("Run all tasks once and exit (default: serve loop)"),
    config: z.string().optional().describe("Explicit rig.yml path"),
  },
  async ({ once, config }) => {
    const args = ["rig"]
    if (once) args.push("--once")
    if (config) args.push("--config", config)
    const res = spawnSync("bun", [FLUXLING, ...args], { encoding: "utf8", timeout: 120_000 })
    return {
      content: [{ type: "text", text: (res.stdout ?? "").slice(0, 60000) }],
    }
  },
)

// Entry: stdio (default) or HTTP (--port).
const portIdx = process.argv.indexOf("--port")
if (portIdx >= 0) {
  const port = Number(process.argv[portIdx + 1] ?? 25130)
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  Bun.serve({
    port,
    async fetch(req) {
      const url = new URL(req.url)
      if (url.pathname !== "/mcp") return new Response("fluxling-mcp: use /mcp", { status: 404 })
      const res = await transport.handleRequest(req, { sessionId: url.searchParams.get("sessionId") ?? undefined })
      return res
    },
  })
  console.error(`[fluxling-mcp] HTTP on :${port}/mcp`)
} else {
  await server.connect(new StdioServerTransport())
}