/** The user's preferences that are not secrets, held by the home node so every device and everything the node says
 * itself (a proposal's steps, a permission question) agree. Each change is a `settings.changed` event, audited like
 * any other change (docs/design/settings-and-connections.md §3.5). The first field is the language.
 */
import type { DatabaseSync } from "node:sqlite";
import { recordDomainEvent } from "./events.ts";
import { THINKING_LEVELS, type ThinkingLevel } from "./conversations.ts";
import { iso } from "./ids.ts";
import type { World } from "./world.ts";

export const LOCALES = ["zh", "en"] as const;
export type Locale = (typeof LOCALES)[number];

/** Each language's tag, for dates, numbers and what a web page is asked for. Adding a language starts here (and in
 * the UI's dict.ts); every text the node writes itself is a table keyed by Locale, so the compiler lists the rest. */
export const LOCALE_TAGS: Record<Locale, string> = { zh: "zh-CN", en: "en-US" };
export const localeTag = (locale: Locale): string => LOCALE_TAGS[locale];
/** What a web page is asked for, as a browser set to this language would: it, then English. */
export function acceptLanguage(locale: Locale): string {
  const tag = LOCALE_TAGS[locale], base = tag.split("-")[0]!;
  return base === "en" ? `${tag},en;q=0.9` : `${tag},${base};q=0.9,en;q=0.8`;
}

export interface UserSettings {
  /** The language Zirma speaks on every device. Null until a device sets it from its system language. */
  locale: Locale | null;
  /** How the user wants Zirma to address them. Null until they have chosen a name. */
  preferredName: string | null;
  /** The model a conversation uses unless it chose its own (`provider/model`); null: the engine's default. */
  model: string | null;
  /** The thinking level a conversation uses unless it chose its own; null: the model's default. */
  thinking: ThinkingLevel | null;
  /** When the first-run walkthrough was finished or skipped (ISO time). Null: it is still owed, on whichever device opens next. */
  firstRunAt: string | null;
  /** The sidebar's pages as the user arranged them: `order` lists page keys in the order wanted (a page not in it
   * keeps its place after them), `hidden` the ones taken out of the sidebar. Null: as they come. Which pages can be
   * hidden is the app's to say (the Today page and Settings cannot); this only keeps the choice. */
  pages: PageLayout | null;
  /** Speaking and listening (docs/design/voice.md §3). */
  voice: VoiceSettings;
  /** What the assistant is called; null: Zirma. The user's to change; its voice is `voice.voice`. */
  assistantName: string | null;
  /** What Zirma reminds the user of on its own, and how early (docs/design/reminders.md §5). */
  reminders: ReminderSettings;
}
/** Each kind of reminder, with its own switch (docs/design/reminders.md §5). */
export interface ReminderSettings {
  /** Events with a time, this many minutes before they start. */
  events: { on: boolean; beforeMin: number };
  /** Todos with an hour they are due by, this many minutes before it. */
  todos: { on: boolean; beforeMin: number };
  /** New mail from these senders (addresses), and, when `important` is on, what Gmail marks important in the main
   * inbox. Off while both are empty. `since`: when it was last turned on (ISO), set by the node; only mail that came
   * after it is told, so turning it on never sets off a row of old mail. */
  mail: { senders: string[]; important: boolean; since: string | null };
}
/** The choices the settings offer for how early: the same as @zirma/protocol's, which the devices draw them from. */
export const EVENT_REMINDER_MINUTES = [5, 10, 15, 30, 60] as const;
export const TODO_REMINDER_MINUTES = [15, 30, 60, 120, 180] as const;
export const MAX_REMINDER_SENDERS = 100;
/** What a home node starts with; @zirma/protocol keeps the same, for a device talking to an older node. */
const REMINDER_DEFAULTS: ReminderSettings = {
  events: { on: true, beforeMin: 10 },
  todos: { on: true, beforeMin: 60 },
  mail: { senders: [], important: false, since: null },
};
/** Mail reminders are on while there is something to remind of. */
export const mailRemindersOn = (mail: ReminderSettings["mail"]): boolean => mail.important || mail.senders.length > 0;
/** What the assistant is called until the user names it: the product's own name. */
export const DEFAULT_ASSISTANT_NAME = "Zirma";
/** The name the assistant goes by: the user's choice, else Zirma. */
export const assistantNameOf = (settings: Pick<UserSettings, "assistantName">): string =>
  settings.assistantName ?? DEFAULT_ASSISTANT_NAME;
export interface PageLayout { order: string[]; hidden: string[] }
export interface VoiceSettings {
  /** For now: Zirma says nothing out loud anywhere, only shows. Replies to quick talk are read out unless muted. */
  muted: boolean;
  /** `system:<name>`, `model:<name>` or `elevenlabs|inworld|boson:<voice id>`; null: the default for the language. */
  voice: string | null;
  /** 0.7–1.5; 1 is the voice's own pace. */
  rate: number;
  /** Words the user says that a speech model may not know (names, terms): given to it with every recording. */
  words: string[];
}
export const MAX_VOICE_WORDS = 40;
const VOICE_DEFAULTS: VoiceSettings = { muted: false, voice: null, rate: 1, words: [] };
/** Voice settings no longer kept, which a world's stored settings or an older device may still carry: passed over.
 * `speakFigure` was for the Mac's figure, taken away 2026-12-09 (docs/design/status-and-speech.md §3). */
const RETIRED_VOICE = new Set(["speakFigure"]);

export class SettingsError extends Error {
  override readonly name = "SettingsError";
}

const DEFAULTS: UserSettings = { locale: null, preferredName: null, model: null, thinking: null, firstRunAt: null, pages: null, voice: VOICE_DEFAULTS, assistantName: null, reminders: REMINDER_DEFAULTS };
/** The Mac's voice, the local model's, or a speech service's (its own voice id). */
const VOICE_ID = /^(system|model|elevenlabs|inworld|boson):[^\n\r]{1,120}$/;
const PAGE_KEY = /^[a-z][a-z0-9_-]{0,31}\.[a-z][a-z0-9_-]{0,31}$/;
const MODEL = /^[A-Za-z0-9._-]{1,64}\/[^\s/][^\s]{0,199}$/;

export function getSettings(world: World): UserSettings {
  const rows = world.db.prepare("SELECT key, value FROM core_settings").all();
  const stored = Object.fromEntries(rows.map((row) => [row.key as string, JSON.parse(row.value as string)]));
  return { ...DEFAULTS, ...pick(stored) };
}

/** The language for text the node writes itself; English until the user's devices have said otherwise. */
export function userLocale(world: World): Locale {
  return localeOf(world.db);
}

/** The language the user's devices saved, or null before one has (a node starts before the app first opens). */
export function savedLocale(world: World): Locale | null {
  return savedIn(world.db);
}

/** The same as userLocale, inside a transaction that has only the database. */
export function localeOf(db: DatabaseSync): Locale {
  return savedIn(db) ?? "en";
}

function savedIn(db: DatabaseSync): Locale | null {
  const row = db.prepare("SELECT value FROM core_settings WHERE key = 'locale'").get();
  const locale = row ? JSON.parse(row.value as string) as unknown : null;
  return LOCALES.includes(locale as Locale) ? locale as Locale : null;
}

function pick(value: Record<string, unknown>): Partial<UserSettings> {
  const out: Partial<UserSettings> = {};
  if ("locale" in value) {
    if (value.locale !== null && !LOCALES.includes(value.locale as Locale)) throw new SettingsError(`locale must be one of: ${LOCALES.join(", ")}`);
    out.locale = value.locale as Locale | null;
  }
  if ("preferredName" in value) {
    const name = value.preferredName;
    if (name === null) out.preferredName = null;
    else {
      if (typeof name !== "string" || /\p{Cc}/u.test(name)) throw new SettingsError("preferredName must be text without control characters");
      const trimmed = name.trim();
      if (!trimmed || trimmed.length > 80) throw new SettingsError("preferredName must be between 1 and 80 characters");
      out.preferredName = trimmed;
    }
  }
  if ("assistantName" in value) {
    const name = value.assistantName;
    if (name === null) out.assistantName = null;
    else {
      if (typeof name !== "string" || /\p{Cc}/u.test(name)) throw new SettingsError("assistantName must be text without control characters");
      const trimmed = name.trim();
      if (trimmed.length > 40) throw new SettingsError("assistantName is at most 40 characters");
      out.assistantName = trimmed || null;
    }
  }
  if ("model" in value) {
    if (value.model !== null && (typeof value.model !== "string" || !MODEL.test(value.model))) throw new SettingsError("model is provider/model, or null");
    out.model = value.model as string | null;
  }
  if ("thinking" in value) {
    if (value.thinking !== null && !THINKING_LEVELS.includes(value.thinking as ThinkingLevel)) throw new SettingsError(`thinking must be one of: ${THINKING_LEVELS.join(", ")}`);
    out.thinking = value.thinking as ThinkingLevel | null;
  }
  if ("firstRunAt" in value) {
    const at = value.firstRunAt;
    if (at !== null && (typeof at !== "string" || at.length > 40 || Number.isNaN(Date.parse(at)))) throw new SettingsError("firstRunAt is a time, or null");
    out.firstRunAt = at === null ? null : new Date(at as string).toISOString();
  }
  if ("pages" in value) {
    const pages = value.pages as Partial<PageLayout> | null;
    const keys = (list: unknown) => Array.isArray(list) && list.length <= 64 && list.every((key) => typeof key === "string" && PAGE_KEY.test(key));
    if (pages !== null && (typeof pages !== "object" || !keys(pages.order) || !keys(pages.hidden))) throw new SettingsError("pages is { order, hidden }, lists of page keys, or null");
    out.pages = pages === null ? null : { order: [...new Set(pages.order!)], hidden: [...new Set(pages.hidden!)] };
  }
  if ("voice" in value) out.voice = voiceSettings(value.voice);
  if ("reminders" in value) out.reminders = reminderSettings(value.reminders);
  return out;
}

const EMAIL = /^[^\s@<>]{1,64}@[^\s@<>]{1,255}$/;

/** A whole or partial reminders object, each part whole or partial; what it leaves out keeps its default. */
function reminderSettings(input: unknown): ReminderSettings {
  const object = (value: unknown, name: string) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new SettingsError(`${name} is an object`);
    return value as Record<string, unknown>;
  };
  const value = object(input, "reminders");
  const unknown = Object.keys(value).filter((key) => !(key in REMINDER_DEFAULTS));
  if (unknown.length) throw new SettingsError(`Unknown reminders setting: ${unknown.join(", ")}`);
  const timed = (key: "events" | "todos", minutes: readonly number[]) => {
    const part = { ...REMINDER_DEFAULTS[key] };
    if (!(key in value)) return part;
    const given = object(value[key], `reminders.${key}`);
    if ("on" in given) {
      if (typeof given.on !== "boolean") throw new SettingsError(`reminders.${key}.on is true or false`);
      part.on = given.on;
    }
    if ("beforeMin" in given) {
      if (!minutes.includes(given.beforeMin as number)) throw new SettingsError(`reminders.${key}.beforeMin is one of: ${minutes.join(", ")}`);
      part.beforeMin = given.beforeMin as number;
    }
    return part;
  };
  const mail = { ...REMINDER_DEFAULTS.mail, senders: [...REMINDER_DEFAULTS.mail.senders] };
  if ("mail" in value) {
    const given = object(value.mail, "reminders.mail");
    if ("senders" in given) {
      const senders = given.senders;
      if (!Array.isArray(senders) || !senders.every((sender) => typeof sender === "string")) throw new SettingsError("reminders.mail.senders is a list of addresses");
      const kept = [...new Set((senders as string[]).map((sender) => sender.trim().toLowerCase()).filter(Boolean))];
      if (kept.some((sender) => !EMAIL.test(sender))) throw new SettingsError("each of reminders.mail.senders is an email address");
      if (kept.length > MAX_REMINDER_SENDERS) throw new SettingsError(`at most ${MAX_REMINDER_SENDERS} senders`);
      mail.senders = kept;
    }
    if ("important" in given) {
      if (typeof given.important !== "boolean") throw new SettingsError("reminders.mail.important is true or false");
      mail.important = given.important;
    }
    if ("since" in given) {
      const since = given.since;
      if (since !== null && (typeof since !== "string" || Number.isNaN(Date.parse(since)))) throw new SettingsError("reminders.mail.since is a time, or null");
      mail.since = since === null ? null : new Date(since as string).toISOString();
    }
  }
  return { events: timed("events", EVENT_REMINDER_MINUTES), todos: timed("todos", TODO_REMINDER_MINUTES), mail };
}

/** A whole or partial voice object; what it leaves out keeps its default (updateSettings merges onto the current). */
function voiceSettings(input: unknown): VoiceSettings {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new SettingsError("voice is an object");
  const value = input as Record<string, unknown>;
  const unknown = Object.keys(value).filter((key) => !(key in VOICE_DEFAULTS) && !RETIRED_VOICE.has(key));
  if (unknown.length) throw new SettingsError(`Unknown voice setting: ${unknown.join(", ")}`);
  const out: VoiceSettings = { ...VOICE_DEFAULTS };
  if ("muted" in value) {
    if (typeof value.muted !== "boolean") throw new SettingsError("voice.muted is true or false");
    out.muted = value.muted;
  }
  if ("voice" in value) {
    if (value.voice !== null && (typeof value.voice !== "string" || !VOICE_ID.test(value.voice))) throw new SettingsError("voice.voice is system:<name>, model:<name> or <service>:<voice id>, or null");
    out.voice = value.voice as string | null;
  }
  if ("rate" in value) {
    if (typeof value.rate !== "number" || !(value.rate >= 0.7 && value.rate <= 1.5)) throw new SettingsError("voice.rate is between 0.7 and 1.5");
    out.rate = Math.round(value.rate * 100) / 100;
  }
  if ("words" in value) {
    const words = value.words;
    if (!Array.isArray(words) || !words.every((word) => typeof word === "string")) throw new SettingsError("voice.words is a list of words");
    const kept = [...new Set((words as string[]).map((word) => word.trim()).filter(Boolean))];
    if (kept.some((word) => word.length > 40 || /\p{Cc}/u.test(word))) throw new SettingsError("a word is at most 40 characters, without control characters");
    if (kept.length > MAX_VOICE_WORDS) throw new SettingsError(`at most ${MAX_VOICE_WORDS} words`);
    out.words = kept;
  }
  return out;
}

export function updateSettings(world: World, patch: Record<string, unknown>, now: number = Date.now()): UserSettings {
  const unknown = Object.keys(patch).filter((key) => !(key in DEFAULTS));
  if (unknown.length) throw new SettingsError(`Unknown setting: ${unknown.join(", ")}`);
  return world.tx((db) => {
    const before = getSettings(world);
    // A voice or reminders patch changes only the fields it names.
    const part = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
    const merged: Record<string, unknown> = { ...patch };
    if (part(patch.voice)) merged.voice = { ...before.voice, ...patch.voice };
    if (part(patch.reminders)) {
      const given = patch.reminders;
      merged.reminders = Object.fromEntries((Object.keys(before.reminders) as (keyof ReminderSettings)[]).map((key) =>
        [key, part(given[key]) ? { ...before.reminders[key], ...given[key] } : given[key] ?? before.reminders[key]]));
      for (const key of Object.keys(given)) if (!(key in before.reminders)) (merged.reminders as Record<string, unknown>)[key] = given[key];
    }
    const changes = pick(merged);
    // When mail reminders were turned on is the node's to say: only mail after it is told.
    if (changes.reminders) {
      const was = mailRemindersOn(before.reminders.mail), is = mailRemindersOn(changes.reminders.mail);
      changes.reminders.mail.since = !is ? null : was ? before.reminders.mail.since : iso(now);
    }
    const changed: Record<string, [unknown, unknown]> = {};
    for (const [key, value] of Object.entries(changes)) {
      if (JSON.stringify(before[key as keyof UserSettings]) === JSON.stringify(value)) continue;
      db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
        .run(key, JSON.stringify(value), iso(now));
      changed[key] = [before[key as keyof UserSettings], value];
    }
    if (Object.keys(changed).length) recordDomainEvent(world, { kind: "settings.changed", subject: "settings", payload: { changes: changed }, now });
    return getSettings(world);
  });
}

/** Until 2026-11-29 the assistant was one of two characters, Ana (a woman's voice, the default) or Kata (a man's),
 * and the character chose the voice when the user had not (docs/design/rename-zirma.md §7). The setting is gone; a
 * Kata user who never picked a voice keeps the one Kata spoke in, so nothing they hear changes. Their name stays
 * whatever they set; unnamed, the assistant is now Zirma. */
export function dropCharacter(db: DatabaseSync): void {
  const read = (key: string): unknown => {
    const row = db.prepare("SELECT value FROM core_settings WHERE key = ?").get(key);
    return row ? JSON.parse(row.value as string) as unknown : undefined;
  };
  if (read("character") === "kata") {
    const voice = { ...VOICE_DEFAULTS, ...(read("voice") as Partial<VoiceSettings> | undefined) };
    if (voice.voice === null) {
      voice.voice = localeOf(db) === "zh" ? "system:Eddy (Chinese (China mainland))" : "system:Daniel";
      db.prepare("INSERT INTO core_settings (key, value, updated_at) VALUES ('voice', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
        .run(JSON.stringify(voice), iso(Date.now()));
    }
  }
  db.prepare("DELETE FROM core_settings WHERE key = 'character'").run();
}
