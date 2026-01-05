export type ExpertRole =
  | "code-archeologist"
  | "bug-hunter"
  | "contrarian"
  | "test-engineer"
  | "docs-researcher"
  | "bundle-auditor";

export function buildExpertScoutPrompt(args: {
  role: ExpertRole;
  userRequest: string;
  bundleFilename: string; // inside temp workspace
}): string {
  const { role, userRequest, bundleFilename } = args;

  const common = `You are an expert agent working from a single markdown bundle.

User request (verbatim):
${userRequest}

Context:
- The ONLY code context you should assume is inside the file: ${bundleFilename}
- You MAY run read-only shell commands to inspect ${bundleFilename} (for example: cat, rg, sed).
- If critical context is missing, list exactly which files/sections are missing and why.

Output requirements:
- Return ONLY schema-valid JSON as your final message.
- Be concrete: include file paths + function/section hints.
- Provide copy/paste-ready code snippets when proposing edits.
- If you cite web sources, include URLs in the citations array.
`;

  const roleFocus: Record<ExpertRole, string> = {
    "code-archeologist": `Focus: map the architecture relevant to the request. Identify entrypoints, key modules, and how the target behavior is wired. Highlight the minimal set of files that matter and why.`,
    "bug-hunter": `Focus: identify likely bugs/race conditions/logic errors related to the request. Look for state inconsistencies, event ordering problems, lifecycle mistakes, and miswired handlers. Propose specific edits.`,
    "contrarian": `Focus: find holes. Assume the first-pass interpretation is wrong. Identify alternative hypotheses, edge cases, and ways proposed fixes could break. Call out ambiguous requirements and propose clarifying tests.`,
    "test-engineer": `Focus: produce a minimal reproducible test plan and regression suite. Derive concrete commands from the bundle (package scripts, make targets). If not present, propose reasonable defaults with clear assumptions.`,
    "docs-researcher": `Focus: use web search to gather authoritative references relevant to the request (framework docs, platform behavior). Summarize what matters for the fix and include URLs. Only cite sources you actually used.`,
    "bundle-auditor": `Focus: evaluate whether the bundle contains enough context. Identify missing glue files, configs, or entrypoints. Recommend a precise follow-up packx query (search strings + include paths).`,
  };

  return `${common}

${roleFocus[role]}

First action:
1) Read ${bundleFilename}.
2) Extract relevant evidence (file paths, functions, code excerpts).
3) Produce your JSON output.`;
}

export function buildExpertSynthesisPrompt(args: {
  userRequest: string;
  bundleFilename: string;
  scoutResultFiles: string[]; // paths inside temp workspace
  outputPathSuggestion: string; // relative output path in real repo
}): string {
  const { userRequest, bundleFilename, scoutResultFiles, outputPathSuggestion } = args;

  return `You are the Synthesizer.

User request (verbatim):
${userRequest}

Inputs:
- Bundle file: ${bundleFilename}
- Scout JSON files (read these):
${scoutResultFiles.map((p) => `  - ${p}`).join("\n")}

Rules:
- Assume the reader only has the bundle content (not the full repo).
- Do not reference code that is not included in the bundle unless you explicitly label it as "missing" and request it.
- Provide precise, copy/paste-ready code edits with exact file paths and location hints.
- Include build/test commands grounded in what's present in the bundle (package.json scripts, make targets, etc.).
- If web research was done, include a short Sources section with URLs.

Your output must be a single JSON object matching the provided schema.
- Set output_path to: ${outputPathSuggestion}
- instructions_markdown must be a full markdown document.

The markdown MUST include these sections (in this order):
1) Title
2) Original Goal (quote the user request)
3) What we know from the bundle (evidence)
4) Proposed changes (step-by-step, with code)
5) Testing plan (commands + what to verify)
6) Risks & edge cases
7) If more context is needed (exact files + why)
8) Sources (optional)
`;
}

export function buildExpertAuditPrompt(args: {
  userRequest: string;
  bundleFilename: string;
  draftInstructionsFile: string;
  scoutResultFiles: string[];
}): string {
  const { userRequest, bundleFilename, draftInstructionsFile, scoutResultFiles } = args;

  return `You are the Auditor.

User request:
${userRequest}

You must audit a draft instructions document for correctness, completeness, and "copy/paste readiness".

Inputs:
- Bundle file: ${bundleFilename}
- Draft instructions markdown: ${draftInstructionsFile}
- Scout JSON files:
${scoutResultFiles.map((p) => `  - ${p}`).join("\n")}

Audit checklist:
- Any claim not grounded in the bundle or an explicit URL is a problem.
- Proposed edits must include exact file paths and location hints.
- Testing plan must include concrete commands.
- If bundle lacks critical context, the draft must request exact files.

Return ONLY schema-valid JSON for the audit schema.
`;
}

export function buildExpertRevisionPrompt(args: {
  userRequest: string;
  bundleFilename: string;
  draftInstructionsFile: string;
  auditJsonFile: string;
  outputPathSuggestion: string;
}): string {
  const { userRequest, bundleFilename, draftInstructionsFile, auditJsonFile, outputPathSuggestion } = args;

  return `You are the Reviser.

Goal: revise the draft instructions markdown to address the auditor findings.

Inputs:
- User request:
${userRequest}
- Bundle file: ${bundleFilename}
- Draft instructions markdown: ${draftInstructionsFile}
- Audit JSON (authoritative): ${auditJsonFile}

Rules:
- Do not introduce new unsupported claims.
- Keep it copy/paste-ready.
- Preserve the required section order.

Output:
Return ONLY schema-valid JSON matching the synthesis schema.
Set output_path to: ${outputPathSuggestion}
`;
}
