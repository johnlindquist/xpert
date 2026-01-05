#!/usr/bin/env bun
/**
 * Minimal smoke test to verify codex can write to designated directories
 */

import { spawn } from "node:child_process";
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

const TEST_DIR = "/tmp/xpert-smoke-test";
const OUTPUT_DIR = path.join(TEST_DIR, ".xpert", "bundles");

async function cleanup() {
  if (existsSync(TEST_DIR)) {
    await rm(TEST_DIR, { recursive: true });
  }
}

async function setup() {
  await cleanup();
  await mkdir(OUTPUT_DIR, { recursive: true });
  await writeFile(path.join(TEST_DIR, "test.txt"), "hello world\n");
}

type TestCase = {
  name: string;
  args: string[];
  expectSuccess: boolean;
};

const testCases: TestCase[] = [
  {
    name: "workspace-write + approval=never (xpert config)",
    args: [
      "exec",
      "--cd", TEST_DIR,
      "--sandbox", "workspace-write",
      "--skip-git-repo-check",
      "-c", 'ask_for_approval="never"',
      "--color", "never",
      `Write the text "smoke test passed" to the file ${OUTPUT_DIR}/result.txt`,
    ],
    expectSuccess: true,
  },
];

async function runTest(tc: TestCase): Promise<{ passed: boolean; output: string }> {
  return new Promise((resolve) => {
    console.log(`\n🧪 Testing: ${tc.name}`);
    console.log(`   Command: codex ${tc.args.slice(0, 6).join(" ")} ...`);

    const proc = spawn("codex", tc.args, {
      stdio: ["pipe", "pipe", "pipe"],
      timeout: 60000,
    });

    let stdout = "";
    let stderr = "";

    proc.stdout?.on("data", (d) => (stdout += d.toString()));
    proc.stderr?.on("data", (d) => (stderr += d.toString()));

    const timeout = setTimeout(() => {
      proc.kill("SIGTERM");
      resolve({ passed: false, output: "TIMEOUT after 60s" });
    }, 60000);

    proc.on("close", (code) => {
      clearTimeout(timeout);
      const output = stdout + "\n" + stderr;

      // Check if the expected file was created
      const resultFile = tc.args[tc.args.length - 1].match(/result\d?\.txt/)?.[0];
      const resultPath = resultFile ? path.join(OUTPUT_DIR, resultFile) : null;
      const fileCreated = resultPath ? existsSync(resultPath) : false;

      const passed = tc.expectSuccess ? (code === 0 && fileCreated) : code !== 0;

      if (passed) {
        console.log(`   ✅ PASSED (exit=${code}, file=${fileCreated})`);
      } else {
        console.log(`   ❌ FAILED (exit=${code}, file=${fileCreated})`);
        console.log(`   Output: ${output.slice(0, 500)}`);
      }

      resolve({ passed, output });
    });
  });
}

async function main() {
  console.log("🔥 xpert smoke test - testing codex sandbox permissions\n");

  await setup();
  console.log(`Test directory: ${TEST_DIR}`);
  console.log(`Output directory: ${OUTPUT_DIR}`);

  const results: { name: string; passed: boolean }[] = [];

  for (const tc of testCases) {
    await setup(); // Fresh state for each test
    const result = await runTest(tc);
    results.push({ name: tc.name, passed: result.passed });
  }

  console.log("\n" + "=".repeat(50));
  console.log("RESULTS:");
  for (const r of results) {
    console.log(`  ${r.passed ? "✅" : "❌"} ${r.name}`);
  }

  const allPassed = results.every((r) => r.passed);
  console.log("\n" + (allPassed ? "✅ All tests passed!" : "❌ Some tests failed"));

  await cleanup();
  process.exit(allPassed ? 0 : 1);
}

main().catch((e) => {
  console.error("Fatal error:", e);
  process.exit(1);
});
