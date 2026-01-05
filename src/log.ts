export type LogLevel = "debug" | "info" | "warn" | "error";

let level: LogLevel = (process.env.CPE_LOG_LEVEL as LogLevel) ?? "info";

const order: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

export function setLogLevel(next: LogLevel) {
  level = next;
}

function shouldLog(lvl: LogLevel) {
  return order[lvl] >= order[level];
}

export function debug(...args: any[]) {
  if (!shouldLog("debug")) return;
  console.error("[debug]", ...args);
}

export function info(...args: any[]) {
  if (!shouldLog("info")) return;
  console.error("[info]", ...args);
}

export function warn(...args: any[]) {
  if (!shouldLog("warn")) return;
  console.error("[warn]", ...args);
}

export function error(...args: any[]) {
  if (!shouldLog("error")) return;
  console.error("[error]", ...args);
}

export function die(message: string, exitCode = 1): never {
  console.error(`[error] ${message}`);
  process.exit(exitCode);
}
