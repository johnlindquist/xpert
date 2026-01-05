import path from "node:path";
import { readFile, writeFile } from "node:fs/promises";
import { info, warn, die } from "../log";
import { codexExec } from "../codex";
import { ensureDir, fileExists, nowRunId, ensureXpertInGitignore } from "../utils";
import { buildBundleAgentPrompt } from "../prompts/bundleAgent";
import { resolveFromPackage } from "../pkgPaths";

export type BundleOptions = {
  workspaceRoot: string;
  userRequest: string;
  name: string;
  model?: string;
  enableSearch?: boolean;
  rawLimitTokens?: number;
  skipGitRepoCheck?: boolean;
  streamToStderr?: boolean;
};

export type BundleResult = {
  bundlePath: string; // absolute
  rawPackxPath: string; // absolute
  packxCommands: string[];
  warnings: string[];
  includedFiles?: string[];
};

const SECRET_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: "private key block", re: /BEGIN (RSA|EC|OPENSSH) PRIVATE KEY/ },
  { name: "aws secret", re: /AWS_SECRET_ACCESS_KEY\s*=/ },
  { name: "generic api key", re: /\bAPI_KEY\s*=/ },
  { name: "generic secret", re: /\bSECRET\s*=/ },
  { name: "openai key", re: /\bsk-[A-Za-z0-9]{20,}/ },
];

function schemaPath(rel: string): string {
  return resolveFromPackage(import.meta.url, rel);
}

export async function runBundleStage(opts: BundleOptions): Promise<BundleResult> {
  const runId = nowRunId();
  const workspaceRoot = path.resolve(opts.workspaceRoot);

  const bundleDir = path.join(workspaceRoot, ".xpert", "bundles");
  const workDir = path.join(workspaceRoot, ".xpert", "work");
  await ensureDir(bundleDir);
  await ensureDir(workDir);
  await ensureXpertInGitignore(workspaceRoot);

  const bundlePath = path.join(bundleDir, `${opts.name}.md`);
  const rawPackxPath = path.join(bundleDir, `.tmp-raw-packx-${opts.name}-${runId}.md`);

  const rawLimit = opts.rawLimitTokens ?? 47000;
  const resultJsonPath = path.join(workDir, `bundle-result-${opts.name}-${runId}.json`);

  info(`Bundle stage: writing to ${path.relative(workspaceRoot, bundlePath)}`);

  const prompt = buildBundleAgentPrompt({
    userRequest: opts.userRequest,
    bundlePath: path.relative(workspaceRoot, bundlePath),
    rawPackxPath: path.relative(workspaceRoot, rawPackxPath),
    rawPackxLimitTokens: rawLimit,
  });

  const schema = schemaPath("schemas/bundle-result.schema.json");

  const res = await codexExec({
    prompt,
    cwd: workspaceRoot,
    model: opts.model,
    search: opts.enableSearch ?? false,
    // workspace-write allows writing to workspaceRoot; --add-dir extends that
    // Note: read-only + add-dir does NOT work (add-dir is ignored in read-only mode)
    sandbox: "workspace-write",
    approvals: "never",
    skipGitRepoCheck: opts.skipGitRepoCheck ?? true,
    outputSchemaPath: schema,
    outputLastMessagePath: resultJsonPath,
    streamToStderr: opts.streamToStderr ?? true,
    // Don't let local AGENTS.md influence the bundle agent
    disableAgentsMd: true,
  });

  if (res.code !== 0) {
    die(`Bundle stage failed (codex exit ${res.code}). See logs above.`);
  }

  if (!fileExists(resultJsonPath)) {
    die(`Bundle stage did not produce expected JSON output at ${resultJsonPath}`);
  }

  let parsed: any;
  try {
    parsed = JSON.parse(await readFile(resultJsonPath, "utf8"));
  } catch (e) {
    die(`Failed to parse bundle JSON output at ${resultJsonPath}: ${(e as Error).message}`);
  }

  const outBundleRel = String(parsed.bundle_path ?? "");
  const outRawRel = String(parsed.raw_packx_path ?? "");

  const outBundleAbs = path.resolve(workspaceRoot, outBundleRel);
  const outRawAbs = path.resolve(workspaceRoot, outRawRel);

  if (!fileExists(outBundleAbs)) {
    die(`Bundle file missing: ${outBundleAbs}`);
  }
  if (!fileExists(outRawAbs)) {
    warn(`Raw packx file missing (continuing): ${outRawAbs}`);
  }

  // Secret scan bundle (hard fail)
  const bundleText = await readFile(outBundleAbs, "utf8");
  const secretHits = SECRET_PATTERNS.filter((p) => p.re.test(bundleText));
  if (secretHits.length) {
    const names = secretHits.map((h) => h.name).join(", ");
    die(
      `Bundle appears to contain secrets (${names}). Refusing to continue. Inspect ${outBundleRel} and tighten excludes.`
    );
  }

  // Basic structure checks (warnings only)
  const requiredMarkers = [
    "## Original Goal",
    "## Executive Summary",
    "## Implementation Guide",
    "## Instructions For The Next AI Agent",
  ];
  const missingMarkers = requiredMarkers.filter((m) => !bundleText.includes(m));
  if (missingMarkers.length) {
    warn(`Bundle is missing expected sections: ${missingMarkers.join(", ")}`);
  }

  const packxCommands = Array.isArray(parsed.packx_commands)
    ? parsed.packx_commands.map((x: any) => String(x))
    : [];

  const warningsArr = Array.isArray(parsed.warnings) ? parsed.warnings.map((x: any) => String(x)) : [];
  const includedFiles = Array.isArray(parsed.included_files)
    ? parsed.included_files.map((x: any) => String(x))
    : undefined;

  // Write a tiny sidecar for traceability
  const sidecar = {
    run_id: runId,
    user_request: opts.userRequest,
    bundle_path: outBundleRel,
    raw_packx_path: outRawRel,
    token_limit_raw: parsed.token_limit_raw,
    packx_commands: packxCommands,
    warnings: warningsArr,
  };
  const sidecarPath = path.join(workDir, `bundle-sidecar-${opts.name}-${runId}.json`);
  await writeFile(sidecarPath, JSON.stringify(sidecar, null, 2), "utf8");

  return {
    bundlePath: outBundleAbs,
    rawPackxPath: outRawAbs,
    packxCommands,
    warnings: warningsArr,
    includedFiles,
  };
}
