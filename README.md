# codex-packx-expert

A Bun/TypeScript CLI that orchestrates **packx -> Codex expert agents** to produce:

1) An **expert-friendly, copy/paste-ready markdown bundle** in `./expert-bundles/<name>.md`
2) A **single expert instruction file** in `./expert/<name>.md`

Designed for use from tools like Claude Code (clean stdout).

## Requirements

- `bun` installed
- `codex` installed + authenticated (`codex login`)
- `packx` installed (used by the bundle stage)

## Install

```bash
bun install
```

## Commands

### Doctor

```bash
bun run doctor
```

Checks for `codex` and `packx`.

### Bundle only

```bash
codex-packx-expert bundle "Review the notes window focus logic"
# or stdin
cat prompt.md | codex-packx-expert bundle -
```

By default prints only:

```
OUTPUT_FILE_PATH: expert-bundles/<name>.md
```

Add `--dump` to print the whole bundle to stdout for copy/paste.

### Expert only (from an existing bundle)

```bash
codex-packx-expert expert --bundle expert-bundles/<name>.md "<same request>"
```

### End-to-end (bundle -> expert)

```bash
codex-packx-expert solve "Review the notes window focus logic"
```

Outputs:

```
OUTPUT_FILE_PATH: expert/<name>.md
```

Add `--dump` to print the full expert instructions markdown.

## Safety defaults

- Codex runs with `--sandbox workspace-write` and `--ask-for-approval never` by default.
- Bundle stage enforces strong default excludes and rejects obvious secret patterns.

Tune flags with `--help`.
