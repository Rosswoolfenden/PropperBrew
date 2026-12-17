"use client";

import { useId, useRef, useState, type FormEvent } from "react";
import {
  BREW_METHOD_LABELS,
  BREW_METHODS,
  CreateBrewRecipeInput,
  formatSetting,
  grindBand,
  grinderById,
  GRINDERS,
  parseDuration,
  parseSetting,
  toMicrons,
  type BrewMethod,
  type Grinder,
} from "@propperbrew/shared";
import { showFormErrors } from "@/lib/form-errors";

type StepDraft = { key: number; time: string; water: string; title: string; note: string };

const MESSAGES: Record<string, string> = {
  coffeeDoseG: "Enter a dose up to 100g",
  waterWeightG: "Enter up to 5,000g of water",
  waterTempC: "Enter a temperature between 0 and 100°C",
  totalBrewTimeSeconds: "Enter a time like 2:45",
  steps: "Steps need to be in time order",
};
const optionalNumber = (text: string) => (text.trim() === "" ? undefined : Number(text.replace(",", ".")));
const optionalText = (text: string) => text.trim() || undefined;
const OTHER = "other";
const GRINDER_OPTIONS = [...GRINDERS].sort((a, b) => a.name.localeCompare(b.name));
/** An example setting in the grinder's own terms. */
const settingExample = (g: Grinder | undefined) =>
  !g ? "Medium-fine" : g.scale.kind === "clicks" ? "24 clicks" : g.scale.kind === "rotation" ? "1.5.2" : String(Math.round((g.min + g.max) / 2));

/**
 * A brew recipe: coffee, method, dose, water, temperature, time, grind, notes and optional timed
 * steps. Used for roasters' recommendations (dashboard) and community recipes (coffee pages).
 */
export function RecipeForm({
  label,
  heading,
  coffees,
  submitLabel,
  pendingLabel,
  successText,
  onSubmit,
}: {
  label: string;
  heading: string;
  /** The coffees it can be for; with one, there's no choice to make. */
  coffees: { id: string; name: string }[];
  submitLabel: string;
  pendingLabel: string;
  successText: string;
  /** Save it; resolves once saved (the form then clears), rejects with a message to show. */
  onSubmit: (input: CreateBrewRecipeInput) => Promise<void>;
}) {
  const [beanId, setBeanId] = useState(coffees[0]!.id);
  const [method, setMethod] = useState<BrewMethod>("v60");
  const [f, setF] = useState({ dose: "", water: "", temp: "", time: "", grinder: "", otherGrinder: "", grind: "", notes: "" });
  const grinder = grinderById(f.grinder);
  const setting = grinder ? parseSetting(grinder, f.grind) : null;
  const nextKey = useRef(1);
  const [steps, setSteps] = useState<StepDraft[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [added, setAdded] = useState(false);
  const idBase = useId();

  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const set = (key: keyof typeof f) => (e: { target: { value: string } }) => (setF((x) => ({ ...x, [key]: e.target.value })), setAdded(false));
  const updateStep = (key: number, patch: Partial<StepDraft>) => setSteps((all) => all.map((s) => (s.key === key ? { ...s, ...patch } : s)));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const formEl = e.currentTarget as HTMLFormElement;
    const found: Record<string, string> = {};
    if (!f.dose.trim()) found.coffeeDoseG = "Enter the coffee dose";
    if (!f.water.trim()) found.waterWeightG = "Enter the total water";
    if (grinder && f.grind.trim() && setting === null) {
      found.grindSetting = `Enter a setting from ${formatSetting(grinder, grinder.min)} to ${formatSetting(grinder, grinder.max)}`;
    }
    const parsedSteps = steps.map((s, i) => {
      const at = parseDuration(s.time);
      if (at === null) found[`steps.${i}.time`] = "Enter a time like 0:30";
      return { time: at ?? 0, water: optionalNumber(s.water), title: optionalText(s.title), note: optionalText(s.note) };
    });
    const result = CreateBrewRecipeInput.safeParse({
      coffeeBeanId: beanId,
      brewMethod: method,
      coffeeDoseG: optionalNumber(f.dose) ?? NaN,
      waterWeightG: optionalNumber(f.water) ?? NaN,
      waterTempC: optionalNumber(f.temp),
      grinderModel: grinder ? grinder.name : f.grinder === OTHER ? optionalText(f.otherGrinder) : undefined,
      grindSetting: optionalText(f.grind),
      totalBrewTimeSeconds: f.time.trim() ? (parseDuration(f.time) ?? NaN) : undefined,
      steps: parsedSteps,
      notes: optionalText(f.notes),
    });
    if (!result.success) {
      for (const issue of result.error.issues) {
        const path = issue.path.join(".");
        found[path] ??= MESSAGES[path] ?? (path.endsWith(".water") ? "Enter grams of water" : "Check this value");
      }
    }
    if (!result.success || Object.keys(found).length > 0) return showFormErrors(formEl, () => setErrors(found));
    setErrors(found);
    setBusy(true);
    setFailed(null);
    onSubmit(result.data)
      .then(() => {
        setF((x) => ({ dose: "", water: "", temp: "", time: "", grinder: x.grinder, otherGrinder: x.otherGrinder, grind: "", notes: "" }));
        setSteps([]);
        setAdded(true);
      })
      .catch((err: unknown) => setFailed(err instanceof Error ? err.message : "That didn't save. Try again."))
      .finally(() => setBusy(false));
  };

  const err = (key: string) => errors[key] && <span className="field-error">{errors[key]}</span>;
  return (
    <form className="rec-form" onSubmit={submit} aria-label={label} noValidate>
      <h4>{heading}</h4>
      <div className="form-row">
        {/* Labelled by id, not by wrapping: a wrapped <select> adds its chosen option to its name. */}
{coffees.length > 1 && (
        <div className="field">
          <label htmlFor={`${idBase}-coffee`} className="eyebrow">
            Coffee
          </label>
          <select id={`${idBase}-coffee`} value={beanId} onChange={(e) => setBeanId(e.target.value)}>
            {coffees.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        )}
        <div className="field">
          <label htmlFor={`${idBase}-method`} className="eyebrow">
            Brew method
          </label>
          <select id={`${idBase}-method`} value={method} onChange={(e) => setMethod(e.target.value as BrewMethod)}>
            {BREW_METHODS.map((m) => (
              <option key={m} value={m}>
                {BREW_METHOD_LABELS[m]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="form-row">
        <label className="field">
          <span className="eyebrow">Coffee dose (g)</span>
          <input inputMode="decimal" placeholder="15" value={f.dose} onChange={set("dose")} aria-invalid={!!errors.coffeeDoseG} />
          {err("coffeeDoseG")}
        </label>
        <label className="field">
          <span className="eyebrow">Total water (g)</span>
          <input inputMode="decimal" placeholder="250" value={f.water} onChange={set("water")} aria-invalid={!!errors.waterWeightG} />
          {err("waterWeightG")}
        </label>
      </div>
      <div className="form-row">
        <label className="field">
          <span className="eyebrow">Temperature (°C)</span>
          <input inputMode="decimal" placeholder="94" value={f.temp} onChange={set("temp")} aria-invalid={!!errors.waterTempC} />
          {err("waterTempC")}
        </label>
        <label className="field">
          <span className="eyebrow">Brew time</span>
          <input placeholder="2:45" value={f.time} onChange={set("time")} aria-invalid={!!errors.totalBrewTimeSeconds} />
          {err("totalBrewTimeSeconds")}
        </label>
      </div>
      <div className="form-row">
        <div className="field">
          <label htmlFor={`${idBase}-grinder`} className="eyebrow">
            Grinder
          </label>
          <select id={`${idBase}-grinder`} value={f.grinder} onChange={set("grinder")}>
            <option value="">Not saying</option>
            {GRINDER_OPTIONS.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
            <option value={OTHER}>Another grinder</option>
          </select>
        </div>
        {f.grinder === OTHER && (
          <label className="field">
            <span className="eyebrow">Which grinder</span>
            <input placeholder="Make and model" maxLength={80} value={f.otherGrinder} onChange={set("otherGrinder")} />
          </label>
        )}
        <label className="field">
          <span className="eyebrow">Grind setting</span>
          <input placeholder={settingExample(grinder)} value={f.grind} onChange={set("grind")} aria-invalid={!!errors.grindSetting} />
          {err("grindSetting")}
          {grinder && setting !== null && (
            <span className="muted">
              About {toMicrons(grinder, setting)} µm · {grindBand(toMicrons(grinder, setting))}. Visitors see it on their own grinder.
            </span>
          )}
        </label>
      </div>
      <label className="field">
        <span className="eyebrow">Why it works</span>
        <textarea rows={3} maxLength={2000} placeholder="How you dial it in at the roastery." value={f.notes} onChange={set("notes")} />
      </label>

      <fieldset className="rec-steps">
        <legend className="eyebrow">Steps (optional)</legend>
        {errors.steps && <span className="field-error">{errors.steps}</span>}
        {steps.map((s, i) => (
          <div key={s.key} className="rec-step">
            <span className="rec-step-number">{String(i + 1).padStart(2, "0")}</span>
            <label className="field">
              <span className="eyebrow">Step {i + 1} title</span>
              <input placeholder="The bloom" value={s.title} onChange={(e) => updateStep(s.key, { title: e.target.value })} />
            </label>
            <label className="field">
              <span className="eyebrow">Step {i + 1} starts at</span>
              <input placeholder="0:00" value={s.time} onChange={(e) => updateStep(s.key, { time: e.target.value })} aria-invalid={!!errors[`steps.${i}.time`]} />
              {err(`steps.${i}.time`)}
            </label>
            <label className="field">
              <span className="eyebrow">Step {i + 1} water to (g)</span>
              <input inputMode="decimal" placeholder="50" value={s.water} onChange={(e) => updateStep(s.key, { water: e.target.value })} />
              {err(`steps.${i}.water`)}
            </label>
            <label className="field rec-step-note">
              <span className="eyebrow">Step {i + 1} instructions</span>
              <input placeholder="Saturate the grounds evenly." value={s.note} onChange={(e) => updateStep(s.key, { note: e.target.value })} />
            </label>
            <button type="button" className="text-button" onClick={() => setSteps((all) => all.filter((x) => x.key !== s.key))}>
              Remove step
            </button>
          </div>
        ))}
        <button
          type="button"
          className="button button-secondary button-sm"
          onClick={() => setSteps((all) => [...all, { key: nextKey.current++, time: "", water: "", title: "", note: "" }])}
        >
          Add step
        </button>
      </fieldset>

      {failed && (
        <p className="alert alert-error" role="alert">
          {failed}
        </p>
      )}
      {added && (
        <p className="alert alert-info" role="status">
          {successText}
        </p>
      )}
      <button type="submit" className="button" disabled={busy}>
        {busy ? pendingLabel : submitLabel}
      </button>
    </form>
  );
}
