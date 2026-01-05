import { createHash } from "node:crypto";
import { readFile, stat, mkdir, appendFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

export async function readStdinText(): Promise<string> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk as Uint8Array);
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function readTextFile(p: string): Promise<string> {
  return await readFile(p, "utf8");
}

export function kebabCase(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/['"`]+/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-+|-+$)/g, "")
    .replace(/-+/g, "-");
}

export function shortNameFromRequest(req: string, maxWords = 7): string {
  const words = req
    .trim()
    .split(/\s+/g)
    .filter(Boolean)
    .slice(0, maxWords);
  const base = kebabCase(words.join(" "));
  return base || "task";
}

export async function ensureDir(dirPath: string) {
  await mkdir(dirPath, { recursive: true });
}

export function fileExists(p: string): boolean {
  return existsSync(p);
}

export async function fileSizeBytes(p: string): Promise<number> {
  const s = await stat(p);
  return s.size;
}

export function abs(p: string, cwd: string) {
  if (path.isAbsolute(p)) return p;
  return path.join(cwd, p);
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function nowRunId(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function estimateTokens(text: string): number {
  // crude heuristic: ~4 chars per token in English/code-ish text
  return Math.ceil(text.length / 4);
}

export function relPath(fromDir: string, target: string): string {
  const r = path.relative(fromDir, target);
  return r || ".";
}

/**
 * Ensures .xpert is in .gitignore (creates file if needed)
 */
export async function ensureXpertInGitignore(workspaceRoot: string): Promise<void> {
  const gitignorePath = path.join(workspaceRoot, ".gitignore");
  const entry = ".xpert";

  if (existsSync(gitignorePath)) {
    const content = await readFile(gitignorePath, "utf8");
    const lines = content.split("\n").map(l => l.trim());
    if (lines.includes(entry) || lines.includes(entry + "/")) {
      return; // Already present
    }
    // Append with newline if file doesn't end with one
    const suffix = content.endsWith("\n") ? "" : "\n";
    await appendFile(gitignorePath, `${suffix}${entry}\n`, "utf8");
  } else {
    // Create new .gitignore
    await writeFile(gitignorePath, `${entry}\n`, "utf8");
  }
}

