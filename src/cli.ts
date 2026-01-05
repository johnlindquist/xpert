import path from "node:path";
import { readFile } from "node:fs/promises";
import { runDoctor } from "./doctor";
import { die, info, setLogLevel, warn } from "./log";
import { readStdinText, readTextFile, shortNameFromRequest } from "./utils";
import { runBundleStage } from "./pipeline/bundle";
import { runExpertStage } from "./pipeline/expert";
import { runSolve } from "./pipeline/solve";

type Flags = Record<string, string | boolean | number | undefined>;

function printHelp() {
  const t = `xpert (codex-packx-expert)

Usage:
  xpert doctor                           # or: xpert-doctor
  xpert bundle [options] <request | ->   # or: xpert-bundle
  xpert expert [options] <request | ->   # or: xpert-expert
  xpert solve  [options] <request | ->   # or: xpert-solve

Input:
  - Pass a request as arguments, or use '-' to read request from stdin.

Options (common):
  --cd <dir>            Workspace root (default: .)
  --name <kebab>        Output name (default: derived from request)
  --model <model>       Codex model override
  --dump                Print the generated markdown file to stdout (still ends with OUTPUT_FILE_PATH)
  --dump-only           Print the generated markdown file only (no OUTPUT_FILE_PATH line)
  --log-level <level>   debug|info|warn|error

Bundle options:
  --raw-limit <n>       packx token cap for raw output (default: 47000)

Expert options:
  --bundle <path>       Path to an existing bundle (default: .xpert/bundles/<name>.md)
  --concurrency <n>     Scout concurrency (default: 2)
  --iterations <n>      Audit/revision passes (default: 2)
  --no-search           Disable web search for docs-researcher

Exit codes:
  0 success, non-zero on error.
`;
  console.error(t);
}

function parseArgs(argv: string[]) {
  const out = {
    command: "" as string,
    positional: [] as string[],
    flags: {} as Flags,
  };

  const args = [...argv];
  out.command = args.shift() ?? "";

  while (args.length) {
    const a = args.shift()!;
    if (a === "--") {
      out.positional.push(...args);
      break;
    }
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        const k = a.slice(2, eq);
        const v = a.slice(eq + 1);
        out.flags[k] = coerce(v);
        continue;
      }
      const k = a.slice(2);
      const next = args[0];
      if (!next || next.startsWith("-")) {
        out.flags[k] = true;
      } else {
        args.shift();
        out.flags[k] = coerce(next);
      }
      continue;
    }
    if (a.startsWith("-")) {
      // simple short flags we care about
      if (a === "-h") {
        out.flags["help"] = true;
        continue;
      }
      out.positional.push(a);
      continue;
    }
    out.positional.push(a);
  }

  return out;
}

function coerce(v: string): string | number {
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

async function readRequest(positional: string[], flags: Flags): Promise<string> {
  if (typeof flags.file === "string") {
    return await readTextFile(String(flags.file));
  }
  if (positional.length === 0) {
    die("Missing request. Provide text args or '-' for stdin.");
  }
  if (positional.length === 1 && positional[0] === "-") {
    const txt = await readStdinText();
    if (!txt.trim()) die("stdin was empty");
    return txt.trim();
  }
  return positional.join(" ").trim();
}

async function maybeDump(filePath: string, dump: boolean, dumpOnly: boolean, outputLine: string) {
  if (!dump && !dumpOnly) {
    process.stdout.write(outputLine + "\n");
    return;
  }
  const contents = await readFile(filePath, "utf8");
  process.stdout.write(contents);
  if (!contents.endsWith("\n")) process.stdout.write("\n");
  if (!dumpOnly) process.stdout.write(outputLine + "\n");
}

const argv = process.argv.slice(2);
const parsed = parseArgs(argv);
const cmd = parsed.command;
const flags = parsed.flags;

if (flags["help"] || !cmd) {
  printHelp();
  process.exit(0);
}

if (typeof flags["log-level"] === "string") {
  setLogLevel(flags["log-level"] as any);
}

const cd = typeof flags.cd === "string" ? String(flags.cd) : ".";
const workspaceRoot = path.resolve(cd);
const model = typeof flags.model === "string" ? String(flags.model) : undefined;
const dump = Boolean(flags.dump);
const dumpOnly = Boolean(flags["dump-only"]);

switch (cmd) {
  case "doctor": {
    const code = await runDoctor();
    process.exit(code);
  }
  case "bundle": {
    const request = await readRequest(parsed.positional, flags);
    const name = typeof flags.name === "string" ? String(flags.name) : shortNameFromRequest(request);
    const rawLimit = typeof flags["raw-limit"] === "number" ? Number(flags["raw-limit"]) : undefined;

    const result = await runBundleStage({
      workspaceRoot,
      userRequest: request,
      name,
      model,
      enableSearch: Boolean(flags.search),
      rawLimitTokens: rawLimit,
      skipGitRepoCheck: flags["require-git"] ? false : true,
    });

    const outRel = path.relative(workspaceRoot, result.bundlePath);
    info(`Bundle created: ${outRel}`);
    if (result.warnings.length) warn(`Bundle warnings: ${result.warnings.join(" | ")}`);

    await maybeDump(result.bundlePath, dump, dumpOnly, `OUTPUT_FILE_PATH: ${outRel}`);
    process.exit(0);
  }
  case "expert": {
    const request = await readRequest(parsed.positional, flags);
    const name = typeof flags.name === "string" ? String(flags.name) : shortNameFromRequest(request);
    const bundlePath = typeof flags.bundle === "string" ? String(flags.bundle) : path.join(workspaceRoot, ".xpert", "bundles", `${name}.md`);

    const concurrency = typeof flags.concurrency === "number" ? Number(flags.concurrency) : undefined;
    const iterations = typeof flags.iterations === "number" ? Number(flags.iterations) : undefined;
    const enableSearch = flags["no-search"] ? false : true;

    const result = await runExpertStage({
      workspaceRoot,
      userRequest: request,
      name,
      model,
      enableSearch,
      concurrency,
      iterations,
      bundlePath,
      skipGitRepoCheck: true,
    });

    const outRel = path.relative(workspaceRoot, result.instructionsPath);
    info(`Expert instructions created: ${outRel}`);

    await maybeDump(result.instructionsPath, dump, dumpOnly, `OUTPUT_FILE_PATH: ${outRel}`);
    process.exit(0);
  }
  case "solve": {
    const request = await readRequest(parsed.positional, flags);
    const name = typeof flags.name === "string" ? String(flags.name) : shortNameFromRequest(request);
    const rawLimit = typeof flags["raw-limit"] === "number" ? Number(flags["raw-limit"]) : undefined;
    const concurrency = typeof flags.concurrency === "number" ? Number(flags.concurrency) : undefined;
    const iterations = typeof flags.iterations === "number" ? Number(flags.iterations) : undefined;
    const enableSearch = flags["no-search"] ? false : true;

    const result = await runSolve({
      workspaceRoot,
      userRequest: request,
      name,
      model,
      enableSearch,
      concurrency,
      iterations,
      rawLimitTokens: rawLimit,
      skipGitRepoCheck: true,
    });

    const outRel = path.relative(workspaceRoot, result.expert.instructionsPath);
    info(`Solve complete. Bundle: ${path.relative(workspaceRoot, result.bundle.bundlePath)}`);

    await maybeDump(result.expert.instructionsPath, dump, dumpOnly, `OUTPUT_FILE_PATH: ${outRel}`);
    process.exit(0);
  }
  default:
    printHelp();
    die(`Unknown command: ${cmd}`);
}
