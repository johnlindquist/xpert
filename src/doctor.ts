import { runCommand } from "./spawn";
import { info, warn } from "./log";

async function check(cmd: string[], name: string) {
  try {
    const res = await runCommand(cmd, { streamToStderr: false });
    if (res.code === 0) {
      info(`${name}: OK`);
      if (res.stdout.trim()) info(`${name} stdout: ${res.stdout.trim().split("\n")[0]}`);
      return true;
    }
    warn(`${name}: exit ${res.code}`);
    return false;
  } catch (e) {
    warn(`${name}: not found or failed: ${(e as Error).message}`);
    return false;
  }
}

export async function runDoctor(): Promise<number> {
  const ok1 = await check(["codex", "--version"], "codex");
  const ok2 = await check(["codex", "login", "status"], "codex login");
  const ok3 = await check(["packx", "--help"], "packx");

  return ok1 && ok2 && ok3 ? 0 : 1;
}
