import { spawn } from "node:child_process";

export type RunOptions = {
  cwd?: string;
  env?: Record<string, string | undefined>;
  stdinText?: string;
  // If true, stream child stdout/stderr to the parent stderr (keeps parent stdout clean)
  streamToStderr?: boolean;
};

export type RunResult = {
  code: number;
  stdout: string;
  stderr: string;
};

export async function runCommand(cmd: string[], opts: RunOptions = {}): Promise<RunResult> {
  return await new Promise<RunResult>((resolve, reject) => {
    const child = spawn(cmd[0], cmd.slice(1), {
      cwd: opts.cwd,
      env: {
        ...process.env,
        ...opts.env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
      if (opts.streamToStderr) process.stderr.write(chunk);
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
      if (opts.streamToStderr) process.stderr.write(chunk);
    });

    child.on("error", (err) => reject(err));

    child.on("close", (code) => {
      resolve({ code: code ?? 0, stdout, stderr });
    });

    if (opts.stdinText !== undefined) {
      child.stdin.write(opts.stdinText);
    }
    child.stdin.end();
  });
}
