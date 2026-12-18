/** A conversation's head and its session settings: the title with what the model has used of its window, the usage
 * bar of a coding session, and the model, thinking, speed and permission mode a session runs with. */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { fastSpeed, type ConversationDetail, type CoreEvent, type SessionMode, type ThinkingLevel } from "@zirma/protocol";
import { intlLocale, t, type Key } from "../i18n/index.ts";
import { ModelPicker } from "../shell/ModelPicker.tsx";
import { ChoicePicker } from "../shell/ChoicePicker.tsx";
import { Icon } from "../shell/icons.tsx";
import { compact, dollars, num, spent, spentLines, type Spent } from "./turnFacts.ts";

const MODES: SessionMode[] = ["plan", "ask", "edits"];
const THINKING: Array<[ThinkingLevel | "", Key]> = [["", "think.default"], ["off", "think.off"], ["low", "think.low"], ["medium", "think.medium"], ["high", "think.high"], ["xhigh", "think.xhigh"], ["max", "think.max"]];

export type SessionToolbar = (title: string, usage: ReactNode) => ReactNode;

/** The session toolbar and the everyday header share the conversation's existing usage subscription. */
export function ConversationHead({ title, detail, sessionToolbar }: { title: string; detail: ConversationDetail | null; sessionToolbar?: SessionToolbar }) {
  const usages = detail ? Object.values(detail.activity ?? {}).flat().filter((event) => event.kind === "run.usage").sort((a, b) => a.seq - b.seq) : [];
  const usage = usages.at(-1);
  if (sessionToolbar) return sessionToolbar(title, <SessionUsage sample={usage?.payload} />);
  const percent = typeof usage?.payload.percent === "number" ? Math.round(usage.payload.percent) : null;
  return (
    <header className="conversation-head">
      <h1>{title}</h1>
      <Stats total={spent(usages)} percent={percent} window={num(usage?.payload.contextWindow)} />
    </header>
  );
}

/** Pi reports a single context snapshot and the spend for that turn. An absent reading is meaningful after compaction. */
function SessionUsage({ sample }: { sample?: CoreEvent["payload"] }) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      const details = disclosure.current;
      if (details?.open && !details.contains(event.target as Node)) details.open = false;
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);
  const reading = (key: string) => {
    const value = sample?.[key];
    return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
  };
  const used = reading("tokens"), capacity = reading("contextWindow") || null;
  const percent = reading("percent") ?? (used !== null && capacity ? used / capacity * 100 : null);
  const input = reading("input"), output = reading("output"), cost = reading("cost");
  const count = (value: number | null) => value === null ? null : value.toLocaleString(intlLocale());
  const label = t("stats.window");
  if (!sample) return <div className="session-usage pending" role="status" title={t("stats.noReport")} aria-label={`${label} · ${t("stats.noReport")}`}><Icon name="clock" /><strong>{label}</strong><span>{t("stats.noReport")}</span></div>;

  const rows: Array<[Key, string | null]> = [
    ["conv.model", typeof sample.model === "string" ? sample.model : null],
    ["stats.usedTokens", count(used)], ["stats.windowTokens", count(capacity)],
    ["stats.in", count(input)], ["stats.out", count(output)],
    ["stats.cacheRead", count(reading("cacheRead"))], ["stats.cacheWrite", count(reading("cacheWrite"))],
    ["stats.estimate", cost === null ? null : cost.toLocaleString(intlLocale(), { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 6 })],
  ];
  const tone = percent !== null && percent > 90 ? "full" : percent !== null && percent > 70 ? "high" : undefined;
  const costText = cost === null ? null : dollars(cost);
  return (
    <details className="session-usage" ref={disclosure}
      onBlur={(event) => { if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.stopPropagation();
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}>
      <summary title={label} aria-label={percent === null ? label : t("conv.context", { n: Math.round(percent) })}>
        <span className="session-window" data-level={tone}>
          <strong>{label}</strong>
          {percent !== null && <span className="session-gauge" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100}
            aria-valuenow={Math.min(100, percent)} aria-valuetext={`${Math.round(percent)}%`}><i style={{ width: `${Math.min(100, percent)}%` }} /></span>}
          <b>{percent === null ? "—" : `${Math.round(percent)}%`}</b>
          {(used !== null || capacity !== null) && <span className="session-capacity">{used === null ? "—" : compact(used)} / {capacity === null ? "—" : compact(capacity)}</span>}
        </span>
        <span className="session-turn-usage">
          <span>{t("stats.lastReport")}</span>
          {input !== null && <span aria-label={`${t("stats.in")} ${count(input)}`}>↑ {compact(input)}</span>}
          {output !== null && <span aria-label={`${t("stats.out")} ${count(output)}`}>↓ {compact(output)}</span>}
          {costText && <span>{costText}</span>}
        </span>
        <Icon name="down" />
      </summary>
      <div className="session-report">
        <p>{t("stats.reportHint")}</p>
        <dl>{rows.map(([key, value]) => value !== null && <div key={key}><dt>{t(key)}</dt><dd>{value}</dd></div>)}</dl>
      </div>
    </details>
  );
}

type TuningPatch = { model?: string | null; thinking?: ThinkingLevel | null; speed?: "fast" | null; mode?: SessionMode };
/** What the row under the composer shows: a conversation's own choices, or those picked for one not started yet. */
export type Tuned = Pick<ConversationDetail["conversation"], "model" | "thinking" | "speed" | "mode" | "projectId">;
/** Before the first message nothing has been picked: the defaults. */
export const UNTUNED: Tuned = { model: null, thinking: null, speed: null, mode: null, projectId: null };

export function SessionSettings({ conversation, preferredModel, onChange }: { conversation: Tuned; preferredModel?: string | null; onChange(patch: TuningPatch): void }) {
  const [expanded, setExpanded] = useState(false);
  const optionsId = useId();
  const change = onChange;
  const mode = conversation.mode ?? "plan";
  return (
    <div className="session-settings">
      <div className="session-settings-row">
        <ModelPicker model={conversation.model} preferred={preferredModel} onChange={(model) => change({ model })} />
        {conversation.projectId && (
          <ChoicePicker label={t("mode.title")} value={mode} mode={mode} icon={<Icon name="shield" />}
            options={MODES.map((value) => ({ value, label: t(`mode.${value}` as Key), short: t(`mode.${value}.short` as Key) }))}
            onChange={(value) => change({ mode: value as SessionMode })} />
        )}
        <TuningToggle tuned={conversation} expanded={expanded} controls={optionsId} onToggle={() => setExpanded((open) => !open)} />
      </div>
      <TuningOptions id={optionsId} tuned={conversation} hidden={!expanded} onChange={change} />
    </div>
  );
}

/** How hard a conversation thinks and how fast it writes: what the two pieces below read and set. */
type Tuning = Pick<Tuned, "model" | "thinking" | "speed">;

const thinkingOptions = () => THINKING.map(([value, label]) => ({ value, label: t(label) }));

/** The 「思考与速度」 button: it opens {@link TuningOptions}, and is marked when either is set. Its parent keeps
 * whether they are open, so it can put the two in different rows (a session's settings, the box that starts one). */
export function TuningToggle({ tuned, expanded, controls, onToggle }: { tuned: Tuning; expanded: boolean; controls: string; onToggle(): void }) {
  const label = t("conv.thinkingSpeed");
  const thinking = tuned.thinking ?? "";
  const thinkingLabel = thinkingOptions().find((option) => option.value === thinking)?.label ?? thinking;
  const title = [thinkingLabel, t(tuned.speed === "fast" ? "speed.fast" : "speed.standard")].join(" · ");
  return (
    <button type="button" className="pick session-tuning" aria-expanded={expanded} aria-controls={controls}
      aria-label={label} title={`${label} · ${title}`} data-custom={!!(tuned.thinking || tuned.speed) || undefined}
      onClick={onToggle}>
      <Icon name="sliders" /><span>{label}</span>
    </button>
  );
}

/** The thinking level and speed, opened by {@link TuningToggle}. */
export function TuningOptions({ id, tuned, hidden, onChange }: { id: string; tuned: Tuning; hidden: boolean; onChange(patch: Pick<TuningPatch, "thinking" | "speed">): void }) {
  // Fast is offered where the chosen model can write faster; with the default model it is kept and used where it can.
  const slash = tuned.model?.indexOf("/") ?? -1;
  const canFast = !tuned.model || !!fastSpeed(tuned.model.slice(0, slash), tuned.model.slice(slash + 1));
  const thinking = tuned.thinking ?? "";
  return (
    <div id={id} className="session-tuning-options" role="group" aria-label={t("conv.thinkingSpeed")} hidden={hidden}>
      <ChoicePicker label={t("conv.thinking")} value={thinking} on={!!thinking} icon={<Icon name="bulb" />}
        options={thinkingOptions()}
        onChange={(value) => onChange({ thinking: (value || null) as ThinkingLevel | null })} />
      <ChoicePicker label={t("speed.title")} title={t(canFast ? "speed.hint" : "speed.none")}
        value={tuned.speed ?? ""} fast={tuned.speed === "fast"}
        icon={<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M11 3 5 11h4.5L9 17l6-8h-4.5z" /></svg>}
        options={[
          { value: "", label: t("speed.standard") },
          { value: "fast", label: t(canFast ? "speed.fast" : "speed.fastNone"), disabled: !canFast },
        ]}
        onChange={(value) => onChange({ speed: value === "fast" ? "fast" : null })} />
    </div>
  );
}

/** How much the conversation has used, after pi-web (github.com/agegr/pi-web, MIT): tokens in and out, cost, and how full the context is. */
function Stats({ total, percent, window }: { total: Spent; percent: number | null; window: number }) {
  if (!total.input && !total.output && percent === null) return null;
  const cost = dollars(total.cost);
  const level = percent === null ? undefined : percent > 90 ? "full" : percent > 70 ? "high" : undefined;
  const title = [
    ...(total.input || total.output ? spentLines(total) : []),
    ...(percent !== null && window ? [t("stats.context", { n: percent, window: compact(window) })] : []),
  ].join("\n");
  return (
    <span className="conv-stats" role="group" aria-label={t("stats.label")} title={title}>
      {total.input > 0 && <span>↑{compact(total.input)}</span>}
      {total.output > 0 && <span>↓{compact(total.output)}</span>}
      {cost && <span>{cost}</span>}
      {percent !== null && (
        <span className="ctx" data-level={level}>
          <svg viewBox="0 0 14 14" aria-hidden="true">
            <circle cx="7" cy="7" r="5.5" />
            <circle cx="7" cy="7" r="5.5" pathLength="100" strokeDasharray={`${Math.max(percent, 2)} 100`} transform="rotate(-90 7 7)" />
          </svg>
          {percent}%
        </span>
      )}
    </span>
  );
}
