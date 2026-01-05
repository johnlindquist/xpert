# xpert (codex-packx-expert)

A Bun/TypeScript CLI that orchestrates **packx → Codex expert agents** to produce:

1. An **expert-friendly, copy/paste-ready markdown bundle** in `.xpert/bundles/<name>.md`
2. A **single expert instruction file** in `.xpert/plans/<name>.md`

Designed for use from tools like Claude Code (clean stdout, progress on stderr).

## Requirements

- `bun` installed
- `codex` installed + authenticated (`codex login`)
- `packx` installed (used by the bundle stage)

## Install

```bash
bun install
bun link    # Installs globally as `xpert`
```

## Commands

All commands available as `xpert <cmd>` or `xpert-<cmd>`:

### Doctor

```bash
xpert doctor
```

Checks for `codex`, `packx`, and authentication.

### Bundle only

```bash
xpert bundle "Review the notes window focus logic"
# or stdin
cat prompt.md | xpert bundle -
```

Output:
```
OUTPUT_FILE_PATH: .xpert/bundles/<name>.md
```

Add `--dump` to print the whole bundle to stdout for copy/paste.

### Expert only (from an existing bundle)

```bash
xpert expert --bundle .xpert/bundles/<name>.md "<same request>"
```

### End-to-end (bundle → expert)

```bash
xpert solve "Review the notes window focus logic"
```

Output:
```
OUTPUT_FILE_PATH: .xpert/plans/<name>.md
```

Add `--dump` to print the full expert instructions markdown.

## Options

```
--cd <dir>            Workspace root (default: .)
--name <kebab>        Output name (default: derived from request)
--model <model>       Codex model override
--dump                Print generated markdown to stdout
--dump-only           Print markdown only (no OUTPUT_FILE_PATH line)
--raw-limit <n>       packx token cap (default: 47000)
--concurrency <n>     Scout concurrency (default: 2)
--iterations <n>      Audit/revision passes (default: 2)
--no-search           Disable web search for docs-researcher
```

## Safety defaults

- **Read-only sandbox**: Codex cannot modify your source files
- **Explicit writable dirs**: Only `.xpert/bundles/` and `.xpert/work/` are writable
- **AGENTS.md disabled**: Local project instructions don't influence the analysis
- **Secret detection**: Bundle stage rejects files with obvious secret patterns
- **Auto-gitignore**: Automatically adds `.xpert` to `.gitignore` when run

## Output structure

```
.xpert/
├── bundles/    # Packx bundles (markdown)
├── plans/      # Expert instruction files
└── work/       # Temp files and sidecars
```

All output is gitignored by default.
