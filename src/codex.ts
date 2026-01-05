import path from "node:path";
import { runCommand } from "./spawn";

export type CodexExecArgs = {
  prompt: string;
  cwd: string;
  model?: string;
  search?: boolean;
  sandbox?: "read-only" | "workspace-write" | "danger-full-access";
  approvals?: "untrusted" | "on-failure" | "on-request" | "never";
  skipGitRepoCheck?: boolean;
  outputSchemaPath?: string;
  outputLastMessagePath?: string;
  configOverrides?: string[];
  additionalWritableDirs?: string[];
  color?: "auto" | "never" | "always";
  streamToStderr?: boolean;
  disableAgentsMd?: boolean;
};

export type CodexExecResult = {
  code: number;
  stdout: string;
  stderr: string;
  outputLastMessagePath?: string;
};

export async function codexExec(args: CodexExecArgs): Promise<CodexExecResult> {
  const cmd: string[] = ["codex", "exec"];

  // Global-ish flags
  cmd.push("--cd", args.cwd);

  if (args.color) {
    cmd.push("--color", args.color);
  } else {
    cmd.push("--color", "never");
  }

  if (args.model) {
    cmd.push("--model", args.model);
  }

  if (args.search) {
    cmd.push("--search");
  }

  if (args.sandbox) {
    cmd.push("--sandbox", args.sandbox);
  }

  // Set approval mode via config to avoid --full-auto overriding sandbox
  // Note: --full-auto forces workspace-write sandbox
  // Note: --dangerously-bypass-approvals-and-sandbox bypasses sandbox entirely
  if (args.approvals) {
    cmd.push("-c", `ask_for_approval="${args.approvals}"`);
  }

  if (args.skipGitRepoCheck) {
    cmd.push("--skip-git-repo-check");
  }

  if (args.additionalWritableDirs?.length) {
    for (const dir of args.additionalWritableDirs) {
      cmd.push("--add-dir", dir);
    }
  }

  // Disable AGENTS.md reading by pointing to non-existent filenames
  // This prevents the tool from being influenced by local project instructions
  if (args.disableAgentsMd) {
    cmd.push("-c", 'project_doc_fallback_filenames=["__XPERT_DISABLED__"]');
  }

  if (args.configOverrides?.length) {
    for (const ov of args.configOverrides) {
      cmd.push("-c", ov);
    }
  }

  if (args.outputSchemaPath) {
    cmd.push("--output-schema", path.resolve(args.outputSchemaPath));
  }

  if (args.outputLastMessagePath) {
    cmd.push("--output-last-message", path.resolve(args.outputLastMessagePath));
  }

  // Read prompt from stdin
  cmd.push("-");

  const res = await runCommand(cmd, {
    cwd: process.cwd(),
    stdinText: args.prompt,
    streamToStderr: args.streamToStderr ?? true,
  });

  return {
    code: res.code,
    stdout: res.stdout,
    stderr: res.stderr,
    outputLastMessagePath: args.outputLastMessagePath,
  };
}
