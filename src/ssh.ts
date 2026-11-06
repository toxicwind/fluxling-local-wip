// fluxling ssh — the estate's sshpass helper (argv-based, zero shell quoting).
//
// Every previous box probe broke on quoting: nested `"` inside a BunShell
// string gets eaten by the 2s-guard shim ("Bad port" / "stricthostchecking"
// typos and permission-denied keyless auth). The fix is the same one the
// fennec RDP lane uses: never let a shell see the command — spawn ssh/scp
// with argv arrays and pass the remote command as ONE argv element.
//
// Box SSOT: CoreELEC 10.0.0.246 root/coreelec (Kodi JSON-RPC :25270).
// From coreelec-box-246-recon skill; verified live 2026-11-05.

export type SshResult = { code: number; stdout: string; stderr: string };

/** Kodi webserver port, verified live 2026-11-05 (guisettings: services.webserverport=25270, auth off). */

export const KODI_PORT = 25270;

const BOX_HOST = process.env.FLUXLING_SSH_HOST ?? "10.0.0.246";
const BOX_PASS = process.env.FLUXLING_SSH_PASS ?? "coreelec";

/** Run a remote command; the command string is ONE argv element (no re-parsing). */
export async function ssh(
  remote: string,
  opts: { host?: string; pass?: string; timeoutMs?: number } = {},
): Promise<SshResult> {
  const host = opts.host ?? BOX_HOST;
  const pass = opts.pass ?? BOX_PASS;
  const proc = Bun.spawn(
    [
      "sshpass", "-p", pass, "ssh", "-T",
      "-o", "StrictHostKeyChecking=no",
      "-o", "ConnectTimeout=6",
      "-o", "PreferredAuthentications=password",
      "-o", "PubkeyAuthentication=no",
      `root@${host}`,
      remote,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const killAt = setTimeout(() => proc.kill(), opts.timeoutMs ?? 30_000);
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;
  clearTimeout(killAt);
  return { code, stdout, stderr };
}

/** Copy a local file to the box (also argv — no shell, no password prompt). */
export async function scp(
  localPath: string,
  remotePath: string,
  opts: { host?: string; pass?: string; timeoutMs?: number } = {},
): Promise<SshResult> {
  const host = opts.host ?? BOX_HOST;
  const pass = opts.pass ?? BOX_PASS;
  const proc = Bun.spawn(
    [
      "sshpass", "-p", pass, "scp",
      "-o", "StrictHostKeyChecking=no",
      "-o", "ConnectTimeout=6",
      "-o", "PreferredAuthentications=password",
      "-o", "PubkeyAuthentication=no",
      localPath, `root@${host}:${remotePath}`,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const killAt = setTimeout(() => proc.kill(), opts.timeoutMs ?? 30_000);
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;
  clearTimeout(killAt);
  return { code, stdout, stderr };
}

/**
 * JSON-RPC against the box's Kodi (port 25270, verified live 2026-11-05:
 * webserver=true, webserverport=25270, webserverauthentication=false).
 * Payload built as an object, serialized here, POSTed with curl -d @file so
 * the RPC body never passes through a shell.
 */
export async function kodiRpc(
  method: string,
  params: Record<string, unknown> = {},
  opts: { host?: string; pass?: string; id?: number } = {},
): Promise<unknown> {
  const payload = JSON.stringify({ jsonrpc: "2.0", id: opts.id ?? 1, method, params });
  const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const local = `/tmp/fluxling-rpc-${stamp}.json`;
  await Bun.write(local, payload);
  const up = await scp(local, "/tmp/kodi-rpc.json", opts);
  if (up.code !== 0) throw new Error(`kodiRpc scp failed: ${up.stderr.slice(0, 200)}`);
  const r = await ssh(`curl -s -m 8 -d @/tmp/kodi-rpc.json http://127.0.0.1:${KODI_PORT}/jsonrpc`, opts);
  try {
    return JSON.parse(r.stdout);
  } catch {
    return { error: `rpc parse failed (rc=${r.code})`, stdout: r.stdout.slice(0, 200), stderr: r.stderr.slice(0, 200) };
  }
}

