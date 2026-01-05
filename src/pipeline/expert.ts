import path from "node:path";
import { readFile, writeFile, copyFile } from "node:fs/promises";
import { info, warn, die } from "../log";
import { codexExec } from "../codex";
import { ensureDir, fileExists, nowRunId } from "../utils";
import { resolveFromPackage } from "../pkgPaths";
import {
  ExpertRole,
  buildExpertScoutPrompt,
  buildExpertSynthesisPrompt,
  buildExpertAuditPrompt,
  buildExpertRevisionPrompt,
} from "../prompts/expertAgents";

export type ExpertOptions = {
  workspaceRoot: string;
  userRequest: string;
  bundlePath: string; // absolute or relative to workspaceRoot
  name: string;
  model?: string;
  enableSearch?: boolean;
  concurrency?: number;
  iterations?: number;
  skipGitRepoCheck?: boolean;
  streamToStderr?: boolean;
};

export type ExpertResult = {
  instructionsPath: string; // absolute
  workDir: string; // absolute
};

function schemaPath(rel: string): string {
  return resolveFromPackage(import.meta.url, rel);
}

async function parseJsonFile(p: string): Promise<any> {
  const text = await readFile(p, "utf8");
  return JSON.parse(text);
}

async function runWithConcurrency<T>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  const q = [...items];
  const runners: Promise<void>[] = [];

  const runOne = async () => {
    while (q.length) {
      const item = q.shift() as T;
      await worker(item);
    }
  };

  for (let i = 0; i < Math.max(1, limit); i++) {
    runners.push(runOne());
  }

  await Promise.all(runners);
}

export async function runExpertStage(opts: ExpertOptions): Promise<ExpertResult> {
  const runId = nowRunId();
  const workspaceRoot = path.resolve(opts.workspaceRoot);

  const workDir = path.join(workspaceRoot, ".xpert", "work", `${opts.name}-${runId}`);
  const tempWorkspace = path.join(workDir, "workspace");

  await ensureDir(tempWorkspace);

  // Copy bundle into an isolated workspace to force agents to rely on it.
  const bundleAbs = path.resolve(workspaceRoot, opts.bundlePath);
  if (!fileExists(bundleAbs)) {
    die(`Bundle path does not exist: ${bundleAbs}`);
  }
  const bundleFilename = "bundle.md";
  const bundleInWorkspace = path.join(tempWorkspace, bundleFilename);
  await copyFile(bundleAbs, bundleInWorkspace);

  // Also write the raw request for traceability
  await writeFile(path.join(tempWorkspace, "request.txt"), opts.userRequest, "utf8");

  const analysisSchema = schemaPath("schemas/expert-analysis.schema.json");
  const synthesisSchema = schemaPath("schemas/expert-synthesis.schema.json");
  const auditSchema = schemaPath("schemas/expert-audit.schema.json");

  const roles: ExpertRole[] = [
    "bundle-auditor",
    "code-archeologist",
    "bug-hunter",
    "contrarian",
    "test-engineer",
    "docs-researcher",
  ];

  const scoutFiles: string[] = [];

  info(`Expert stage: running ${roles.length} scouts (concurrency=${opts.concurrency ?? 2})`);

  await runWithConcurrency(roles, opts.concurrency ?? 2, async (role) => {
    const outPath = path.join(tempWorkspace, `scout-${role}.json`);
    scoutFiles.push(outPath);

    const prompt = buildExpertScoutPrompt({ role, userRequest: opts.userRequest, bundleFilename });

    const res = await codexExec({
      prompt,
      cwd: tempWorkspace,
      model: opts.model,
      search: (opts.enableSearch ?? true) && role === "docs-researcher",
      sandbox: "read-only",
      approvals: "never",
      skipGitRepoCheck: opts.skipGitRepoCheck ?? true,
      outputSchemaPath: analysisSchema,
      outputLastMessagePath: outPath,
      streamToStderr: opts.streamToStderr ?? true,
      disableAgentsMd: true,
    });

    if (res.code !== 0) {
      die(`Scout ${role} failed (codex exit ${res.code}).`);
    }

    if (!fileExists(outPath)) {
      die(`Scout ${role} did not produce output JSON at ${outPath}`);
    }

    // Quick parse validation
    try {
      await parseJsonFile(outPath);
    } catch (e) {
      die(`Scout ${role} produced invalid JSON: ${(e as Error).message}`);
    }
  });

  // Synthesize
  const synthesisOut = path.join(tempWorkspace, "synthesis.json");
  const outputPathSuggestion = path.join(".xpert", "plans", `${opts.name}.md`);

  const synthPrompt = buildExpertSynthesisPrompt({
    userRequest: opts.userRequest,
    bundleFilename,
    scoutResultFiles: scoutFiles.map((p) => path.relative(tempWorkspace, p)),
    outputPathSuggestion,
  });

  info("Expert stage: synthesizing final instructions");

  const synthRes = await codexExec({
    prompt: synthPrompt,
    cwd: tempWorkspace,
    model: opts.model,
    search: false,
    sandbox: "read-only",
    approvals: "never",
    skipGitRepoCheck: opts.skipGitRepoCheck ?? true,
    outputSchemaPath: synthesisSchema,
    outputLastMessagePath: synthesisOut,
    streamToStderr: opts.streamToStderr ?? true,
    disableAgentsMd: true,
  });

  if (synthRes.code !== 0) {
    die(`Synthesis failed (codex exit ${synthRes.code}).`);
  }
  if (!fileExists(synthesisOut)) {
    die(`Synthesis did not produce JSON at ${synthesisOut}`);
  }

  let synthJson: any;
  try {
    synthJson = await parseJsonFile(synthesisOut);
  } catch (e) {
    die(`Failed to parse synthesis JSON: ${(e as Error).message}`);
  }

  let instructionsMd = String(synthJson.instructions_markdown ?? "");
  const outRel = String(synthJson.output_path ?? outputPathSuggestion);
  const instructionsAbs = path.resolve(workspaceRoot, outRel);

  await ensureDir(path.dirname(instructionsAbs));
  await writeFile(instructionsAbs, instructionsMd, "utf8");

  // Audit/Revise loop
  const iterations = Math.max(1, opts.iterations ?? 2);
  let draftPath = path.join(tempWorkspace, "draft-instructions.md");
  await writeFile(draftPath, instructionsMd, "utf8");

  for (let i = 1; i <= iterations; i++) {
    const auditOut = path.join(tempWorkspace, `audit-${i}.json`);

    const auditPrompt = buildExpertAuditPrompt({
      userRequest: opts.userRequest,
      bundleFilename,
      draftInstructionsFile: path.relative(tempWorkspace, draftPath),
      scoutResultFiles: scoutFiles.map((p) => path.relative(tempWorkspace, p)),
    });

    info(`Expert stage: audit pass ${i}/${iterations}`);

    const auditRes = await codexExec({
      prompt: auditPrompt,
      cwd: tempWorkspace,
      model: opts.model,
      search: false,
      sandbox: "read-only",
      approvals: "never",
      skipGitRepoCheck: opts.skipGitRepoCheck ?? true,
      outputSchemaPath: auditSchema,
      outputLastMessagePath: auditOut,
      streamToStderr: opts.streamToStderr ?? true,
      disableAgentsMd: true,
    });

    if (auditRes.code !== 0) {
      warn(`Audit pass ${i} failed (codex exit ${auditRes.code}). Stopping audit loop.`);
      break;
    }

    let auditJson: any;
    try {
      auditJson = await parseJsonFile(auditOut);
    } catch (e) {
      warn(`Audit pass ${i} invalid JSON. Stopping audit loop.`);
      break;
    }

    const needsRevision = Boolean(auditJson.needs_revision);
    if (!needsRevision) {
      info("Audit: no revision needed.");
      break;
    }

    if (i === iterations) {
      warn("Audit requested revision but iterations exhausted.");
      break;
    }

    // Revision
    const revisionOut = path.join(tempWorkspace, `revision-${i}.json`);
    const revisionPrompt = buildExpertRevisionPrompt({
      userRequest: opts.userRequest,
      bundleFilename,
      draftInstructionsFile: path.relative(tempWorkspace, draftPath),
      auditJsonFile: path.relative(tempWorkspace, auditOut),
      outputPathSuggestion: outRel,
    });

    info(`Expert stage: revision pass ${i}/${iterations}`);

    const revRes = await codexExec({
      prompt: revisionPrompt,
      cwd: tempWorkspace,
      model: opts.model,
      search: false,
      sandbox: "read-only",
      approvals: "never",
      skipGitRepoCheck: opts.skipGitRepoCheck ?? true,
      outputSchemaPath: synthesisSchema,
      outputLastMessagePath: revisionOut,
      streamToStderr: opts.streamToStderr ?? true,
      disableAgentsMd: true,
    });

    if (revRes.code !== 0) {
      warn(`Revision pass ${i} failed (codex exit ${revRes.code}). Stopping loop.`);
      break;
    }

    let revJson: any;
    try {
      revJson = await parseJsonFile(revisionOut);
    } catch (e) {
      warn(`Revision pass ${i} invalid JSON. Stopping loop.`);
      break;
    }

    instructionsMd = String(revJson.instructions_markdown ?? instructionsMd);
    await writeFile(instructionsAbs, instructionsMd, "utf8");
    await writeFile(draftPath, instructionsMd, "utf8");
  }

  // Light validation warnings
  if (!instructionsMd.includes("## Original Goal")) {
    warn("Instructions missing 'Original Goal' section.");
  }
  if (!instructionsMd.includes("## Testing")) {
    warn("Instructions missing 'Testing' section.");
  }

  info(`Expert instructions written to ${path.relative(workspaceRoot, instructionsAbs)}`);

  return {
    instructionsPath: instructionsAbs,
    workDir,
  };
}
