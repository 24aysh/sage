/**
 * Builds Sage configuration snippets from the guide's form.
 *
 * Keys, defaults and validation mirror `.github/workflows/sage.yml`,
 * `.env.example` and `apps/agent/src/sage/config.py`; the backend remains the
 * authority and validates every value again at startup.
 */

export type JevMode = "off" | "shadow" | "on";

export type VerificationCommand = {
  id: string;
  command: string;
  required: boolean;
  timeoutSeconds: number;
};

export type SageConfigForm = {
  solverModel: string;
  reviewerModel: string;
  googleContextApproved: boolean;
  maxTurns: number;
  commandTimeoutSeconds: number;
  verificationCommands: VerificationCommand[];
  jevMode: JevMode;
  langsmithTracing: boolean;
  langsmithProject: string;
};

export const MAX_VERIFICATION_COMMANDS = 3;

export const DEFAULT_CONFIG: SageConfigForm = {
  solverModel: "gpt-5.4-mini",
  reviewerModel: "gemini-3.5-flash",
  googleContextApproved: true,
  maxTurns: 30,
  commandTimeoutSeconds: 60,
  verificationCommands: [],
  jevMode: "off",
  langsmithTracing: false,
  langsmithProject: "sage-v2",
};

const CHECK_ID = /^[A-Za-z0-9_.-]+$/;
const RESERVED_CHECK_ID = "git-diff-check";

/** Returns human-readable problems; an empty list means the form is valid. */
export function validateConfig(form: SageConfigForm): string[] {
  const errors: string[] = [];
  if (!form.solverModel.trim()) errors.push("Solver model is required.");
  if (!form.reviewerModel.trim()) errors.push("Reviewer model is required.");
  if (!Number.isInteger(form.maxTurns) || form.maxTurns < 1) errors.push("Max turns must be a whole number of at least 1.");
  if (!Number.isInteger(form.commandTimeoutSeconds) || form.commandTimeoutSeconds < 1)
    errors.push("Command timeout must be a whole number of seconds, at least 1.");
  if (/[\r\n]/.test(form.langsmithProject) || !form.langsmithProject.trim())
    errors.push("LangSmith project must be a single non-empty line.");
  if (form.verificationCommands.length > MAX_VERIFICATION_COMMANDS)
    errors.push(`At most ${MAX_VERIFICATION_COMMANDS} verification commands are supported.`);

  const seen = new Set<string>();
  form.verificationCommands.forEach((check, index) => {
    const label = `Check ${index + 1}`;
    if (!CHECK_ID.test(check.id) || check.id.length > 80)
      errors.push(`${label}: ID may use only letters, digits, ".", "_" and "-" (1–80 characters).`);
    if (check.id === RESERVED_CHECK_ID) errors.push(`${label}: "${RESERVED_CHECK_ID}" is reserved by Sage.`);
    if (seen.has(check.id)) errors.push(`${label}: ID "${check.id}" is used more than once.`);
    seen.add(check.id);
    if (!check.command.trim()) errors.push(`${label}: command is required.`);
    if (/[\r\n\0]/.test(check.command)) errors.push(`${label}: command must be a single line.`);
    if (check.command.includes("'")) errors.push(`${label}: use double quotes inside the command, not single quotes.`);
    if (!Number.isInteger(check.timeoutSeconds) || check.timeoutSeconds < 1 || check.timeoutSeconds > 600)
      errors.push(`${label}: timeout must be between 1 and 600 seconds.`);
  });
  return errors;
}

export function verificationCommandsJson(commands: VerificationCommand[]): string {
  return JSON.stringify(
    commands.map((check) => ({
      id: check.id,
      command: check.command,
      required: check.required,
      timeout_seconds: check.timeoutSeconds,
    })),
  );
}

/** Non-secret settings in the order the installed workflow lists them. */
function settings(form: SageConfigForm): [string, string][] {
  return [
    ["SAGE_RETRIEVAL_INITIAL_CONTEXT_CHARS", "4000"],
    ["OPENAI_MAX_RETRIES", "2"],
    ["SAGE_GOOGLE_MODEL_CONTEXT_APPROVED", String(form.googleContextApproved)],
    ["SOLVER_MODEL", form.solverModel.trim()],
    ["REVIEWER_MODEL", form.reviewerModel.trim()],
    ["SAGE_VERIFICATION_COMMANDS_JSON", verificationCommandsJson(form.verificationCommands)],
    ["SAGE_VERIFICATION_PREFLIGHT", "false"],
    ["SAGE_VERIFICATION_PREFLIGHT_DEPENDENCIES_JSON", "[]"],
    ["LANGSMITH_TRACING", String(form.langsmithTracing)],
    ["LANGSMITH_PROJECT", form.langsmithProject.trim()],
    ["LANGSMITH_WORKSPACE_ID", ""],
    ["LANGSMITH_HIDE_INPUTS", "false"],
    ["LANGSMITH_HIDE_OUTPUTS", "false"],
    ["SAGE_MAX_TURNS", String(form.maxTurns)],
    ["SAGE_RUNS_DIR", ".sage/runs"],
    ["SAGE_SANDBOX_IMAGE", "sage-sandbox:v2"],
    ["SAGE_COMMAND_TIMEOUT_SECONDS", String(form.commandTimeoutSeconds)],
    ["SAGE_MAX_TOOL_OUTPUT_CHARS", "12000"],
    ["SAGE_JEV_NAVIGATION_MODE", form.jevMode],
    ["SAGE_JEV_RELEVANCE_SCORE_THRESHOLD", "1.9"],
    ["SAGE_JEV_RELEVANCE_CONFIDENCE_THRESHOLD", "0.52"],
    ["SAGE_JEV_MODEL", "jev-1.13.0"],
    ["SAGE_JEV_TIMEOUT_SECONDS", "2"],
    ["SAGE_JEV_LOG_INPUT", "false"],
    ["SAGE_JEV_CAPTURE", "false"],
    ["SAGE_GITHUB_API_TIMEOUT_SECONDS", "30"],
    ["SAGE_GITHUB_MAX_COMMENTS", "20"],
    ["SAGE_GITHUB_MAX_COMMENT_PAGES", "5"],
    ["SAGE_GITHUB_MAX_CONTEXT_CHARS", "40000"],
  ];
}

/** The top-level `env:` block for `.github/workflows/sage.yml`. Values stay quoted strings. */
export function workflowEnvBlock(form: SageConfigForm): string {
  // A JSON string literal is also a valid YAML double-quoted scalar.
  const lines = settings(form).map(([key, value]) => `  ${key}: ${JSON.stringify(value)}`);
  return ["env:", ...lines].join("\n");
}

/** Secrets the configuration needs; values are never part of generated files. */
export function requiredSecrets(form: SageConfigForm): string[] {
  const secrets = ["OPENAI_API_KEY", "GEMINI_API_KEY"];
  if (form.jevMode !== "off") secrets.push("TYPESAFE_API_KEY");
  if (form.langsmithTracing) secrets.push("LANGSMITH_API_KEY");
  return secrets;
}

export function secretCommands(form: SageConfigForm): string {
  return requiredSecrets(form)
    .map((name) => `gh secret set ${name}`)
    .join("\n");
}

/** A local `.env` with empty secret placeholders, readable by both `source` and `uv --env-file`. */
export function localEnvFile(form: SageConfigForm): string {
  const secretLines = requiredSecrets(form).map((name) => `${name}=`);
  const settingLines = settings(form)
    .filter(([key]) => !key.startsWith("SAGE_GITHUB_"))
    .map(([key, value]) => (/[\s"{}[\],]/.test(value) && value !== "[]" ? `${key}='${value}'` : `${key}=${value}`));
  return [...secretLines, ...settingLines].join("\n");
}
