import path from "node:path";
import { runBundleStage, BundleOptions, BundleResult } from "./bundle";
import { runExpertStage, ExpertOptions, ExpertResult } from "./expert";

export type SolveOptions = {
  workspaceRoot: string;
  userRequest: string;
  name: string;
  model?: string;
  enableSearch?: boolean;
  concurrency?: number;
  iterations?: number;
  rawLimitTokens?: number;
  skipGitRepoCheck?: boolean;
  streamToStderr?: boolean;
};

export type SolveResult = {
  bundle: BundleResult;
  expert: ExpertResult;
};

export async function runSolve(opts: SolveOptions): Promise<SolveResult> {
  const bundleOpts: BundleOptions = {
    workspaceRoot: opts.workspaceRoot,
    userRequest: opts.userRequest,
    name: opts.name,
    model: opts.model,
    enableSearch: false,
    rawLimitTokens: opts.rawLimitTokens,
    skipGitRepoCheck: opts.skipGitRepoCheck,
    streamToStderr: opts.streamToStderr,
  };

  const bundle = await runBundleStage(bundleOpts);

  const expertOpts: ExpertOptions = {
    workspaceRoot: opts.workspaceRoot,
    userRequest: opts.userRequest,
    name: opts.name,
    model: opts.model,
    enableSearch: opts.enableSearch,
    concurrency: opts.concurrency,
    iterations: opts.iterations,
    skipGitRepoCheck: opts.skipGitRepoCheck,
    streamToStderr: opts.streamToStderr,
    bundlePath: path.relative(opts.workspaceRoot, bundle.bundlePath),
  };

  const expert = await runExpertStage(expertOpts);

  return { bundle, expert };
}
