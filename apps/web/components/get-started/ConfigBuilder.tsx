"use client";

import {
  MAX_VERIFICATION_COMMANDS,
  type JevMode,
  type SageConfigForm,
  type VerificationCommand,
} from "@/lib/sage-config";

type Props = {
  form: SageConfigForm;
  errors: string[];
  onChange: (form: SageConfigForm) => void;
};

const JEV_MODES: { value: JevMode; label: string; hint: string }[] = [
  { value: "off", label: "Off", hint: "Lexical/graph retrieval only. Recommended." },
  { value: "shadow", label: "Shadow", hint: "Score files, keep selection unchanged. Needs TYPESAFE_API_KEY." },
  { value: "on", label: "On", hint: "Filter Solver context by relevance. Needs TYPESAFE_API_KEY." },
];

function toInt(value: string): number {
  return value.trim() === "" ? Number.NaN : Number(value);
}

export function ConfigBuilder({ form, errors, onChange }: Props) {
  const set = <K extends keyof SageConfigForm>(key: K, value: SageConfigForm[K]) => onChange({ ...form, [key]: value });

  const updateCheck = (index: number, patch: Partial<VerificationCommand>) =>
    set(
      "verificationCommands",
      form.verificationCommands.map((check, i) => (i === index ? { ...check, ...patch } : check)),
    );

  const addCheck = () =>
    set("verificationCommands", [
      ...form.verificationCommands,
      {
        id: form.verificationCommands.length === 0 ? "tests" : `check-${form.verificationCommands.length + 1}`,
        command: "",
        required: true,
        timeoutSeconds: 60,
      },
    ]);

  const removeCheck = (index: number) =>
    set(
      "verificationCommands",
      form.verificationCommands.filter((_, i) => i !== index),
    );

  return (
    <div className="builder">
      <fieldset className="builder-group">
        <legend>Models</legend>
        <div className="field-row">
          <label className="field">
            <span>Solver model (OpenAI)</span>
            <input value={form.solverModel} onChange={(e) => set("solverModel", e.target.value)} spellCheck={false} />
          </label>
          <label className="field">
            <span>Reviewer model (Gemini)</span>
            <input value={form.reviewerModel} onChange={(e) => set("reviewerModel", e.target.value)} spellCheck={false} />
          </label>
        </div>
        <label className="toggle">
          <input
            type="checkbox"
            checked={form.googleContextApproved}
            onChange={(e) => set("googleContextApproved", e.target.checked)}
          />
          <span>Allow repository context to be shared with the Google Reviewer model</span>
        </label>
      </fieldset>

      <fieldset className="builder-group">
        <legend>Runtime bounds</legend>
        <div className="field-row">
          <label className="field">
            <span>Max Solver turns</span>
            <input
              type="number"
              min={1}
              value={Number.isNaN(form.maxTurns) ? "" : form.maxTurns}
              onChange={(e) => set("maxTurns", toInt(e.target.value))}
            />
          </label>
          <label className="field">
            <span>Command timeout (seconds)</span>
            <input
              type="number"
              min={1}
              value={Number.isNaN(form.commandTimeoutSeconds) ? "" : form.commandTimeoutSeconds}
              onChange={(e) => set("commandTimeoutSeconds", toInt(e.target.value))}
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="builder-group">
        <legend>Verification checks</legend>
        <p className="field-hint">
          Up to {MAX_VERIFICATION_COMMANDS} trusted commands run inside the network-disabled sandbox after every
          candidate, in addition to <code>git diff --check</code>. Use only tools the sandbox image already has.
        </p>
        {form.verificationCommands.map((check, index) => (
          <div className="check-row" key={index}>
            <label className="field field--id">
              <span>ID</span>
              <input value={check.id} onChange={(e) => updateCheck(index, { id: e.target.value })} spellCheck={false} />
            </label>
            <label className="field field--grow">
              <span>Command</span>
              <input
                value={check.command}
                placeholder="python3 -m pytest -q"
                onChange={(e) => updateCheck(index, { command: e.target.value })}
                spellCheck={false}
              />
            </label>
            <label className="field field--num">
              <span>Timeout</span>
              <input
                type="number"
                min={1}
                max={600}
                value={Number.isNaN(check.timeoutSeconds) ? "" : check.timeoutSeconds}
                onChange={(e) => updateCheck(index, { timeoutSeconds: toInt(e.target.value) })}
              />
            </label>
            <label className="toggle toggle--compact">
              <input
                type="checkbox"
                checked={check.required}
                onChange={(e) => updateCheck(index, { required: e.target.checked })}
              />
              <span>Required</span>
            </label>
            <button type="button" className="icon-btn" onClick={() => removeCheck(index)} aria-label={`Remove check ${index + 1}`}>
              ×
            </button>
          </div>
        ))}
        {form.verificationCommands.length < MAX_VERIFICATION_COMMANDS && (
          <button type="button" className="ghost-btn" onClick={addCheck}>
            Add check
          </button>
        )}
      </fieldset>

      <fieldset className="builder-group">
        <legend>Jev relevance filter</legend>
        <div className="segmented" role="radiogroup" aria-label="Jev mode">
          {JEV_MODES.map((mode) => (
            <button
              key={mode.value}
              type="button"
              role="radio"
              aria-checked={form.jevMode === mode.value}
              className={form.jevMode === mode.value ? "is-active" : undefined}
              onClick={() => set("jevMode", mode.value)}
            >
              {mode.label}
            </button>
          ))}
        </div>
        <p className="field-hint">{JEV_MODES.find((mode) => mode.value === form.jevMode)?.hint}</p>
      </fieldset>

      <fieldset className="builder-group">
        <legend>Observability</legend>
        <label className="toggle">
          <input type="checkbox" checked={form.langsmithTracing} onChange={(e) => set("langsmithTracing", e.target.checked)} />
          <span>Enable LangSmith tracing (sends prompts and repository context to LangSmith)</span>
        </label>
        {form.langsmithTracing && (
          <label className="field">
            <span>LangSmith project</span>
            <input value={form.langsmithProject} onChange={(e) => set("langsmithProject", e.target.value)} spellCheck={false} />
          </label>
        )}
      </fieldset>

      {errors.length > 0 && (
        <ul className="builder-errors" role="alert">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
