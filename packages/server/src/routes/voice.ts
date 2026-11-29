/** Talking to Zirma out loud, and being spoken to: any device that may talk to Zirma may. A speech service's key is a
 * credential, so only this machine sets one. */
import { getSettings, userLocale } from "@zirma/core";
import { Type } from "@zirma/module-kit";
import type { Home } from "../home.ts";
import { isCloudProvider, type CloudProvider } from "../speak-cloud.ts";
import { MAX_VOICE_BYTES } from "../voice.ts";
import { HttpError } from "../wire.ts";
import { ANY_OBJECT, json, need, route, type RouteContext } from "./table.ts";

/** The words the speech model is given with a recording: the user's own list and how they want to be called. */
function vocabulary(home: Home): string {
  const settings = getSettings(home.world);
  return [...new Set([...(settings.preferredName ? [settings.preferredName] : []), ...settings.voice.words])].join(", ");
}

const transcriber = (context: RouteContext<unknown>) => need(context.options.voice);
const speakerOf = (context: RouteContext<unknown>) => need(context.options.speaker);
/** A speech service the voice can be made by, named in the address. */
function cloudService(context: RouteContext<unknown>): CloudProvider {
  const service = context.params.service;
  if (!isCloudProvider(service)) throw new HttpError(404, "Not found");
  return service;
}

export const VOICE_ROUTES = [
  route({
    method: "GET", path: "/api/voice", access: "device",
    async handle({ home, options }) {
      const { voice, speaker } = options;
      if (!voice && !speaker) throw new HttpError(404, "Not found");
      const why = voice ? await voice.unavailable() : "No speech model on this node";
      const settings = getSettings(home.world);
      const speak = speaker ? await speaker.status() : null;
      const current = speaker && speak?.available ? await speaker.pick(settings.voice.voice, userLocale(home.world), settings.character).catch(() => null) : null;
      return json(200, {
        available: !why, reason: why, loaded: voice?.loaded ?? false,
        speak: speak ? { ...speak, current } : { available: false, reason: "Not on this node", voices: [], model: null, modelBytes: 0, current: null },
      });
    },
  }),
  route<Record<string, unknown>>({
    method: "POST", path: "/api/voice/warm", access: "device", body: { json: ANY_OBJECT },
    handle(context) {
      const voice = transcriber(context);
      voice.warm();
      return json(200, { loaded: voice.loaded });
    },
  }),
  route<Buffer>({
    method: "POST", path: "/api/voice/transcribe", access: "device", body: { bytes: { max: MAX_VOICE_BYTES, tooBig: "Recording too long" } },
    async handle(context) {
      const voice = transcriber(context);
      if (!/^audio\/(wav|wave|x-wav)\b/i.test(context.req.headers["content-type"] ?? "")) throw new HttpError(415, "Send 16-bit PCM WAV");
      const wav = context.body;
      if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF" || wav.toString("ascii", 8, 12) !== "WAVE") throw new HttpError(400, "Not a WAV file");
      return json(200, await voice.transcribe(wav, vocabulary(context.home)));
    },
  }),
  route<{ text: string; voice?: string | null; rate?: number }>({
    method: "POST", path: "/api/voice/speak", access: "device",
    body: { json: Type.Object({ text: Type.String(), voice: Type.Optional(Type.Union([Type.String(), Type.Null()])), rate: Type.Optional(Type.Number()) }) },
    async handle(context) {
      const speaker = speakerOf(context);
      const { home, body } = context;
      // What is not given is the user's choice.
      const { voice: settings, character } = getSettings(home.world);
      const wav = await speaker.speak({ text: body.text, voice: body.voice ?? settings.voice, rate: body.rate ?? settings.rate, locale: userLocale(home.world), character });
      return { status: 200, headers: { "Content-Type": "audio/wav", "Content-Length": wav.length, "Cache-Control": "no-store" }, bytes: wav };
    },
  }),
  // Get the chosen voice ready before it is needed (the local model takes seconds to load).
  route<Record<string, unknown>>({
    method: "POST", path: "/api/voice/speak/warm", access: "device", body: { json: ANY_OBJECT },
    handle(context) {
      speakerOf(context).warm(getSettings(context.home.world).voice.voice);
      return json(200, {});
    },
  }),
  // Download and load the local voice model, on the user's word.
  route<Record<string, unknown>>({
    method: "POST", path: "/api/voice/model", access: "device", body: { json: ANY_OBJECT },
    async handle(context) {
      const speaker = speakerOf(context);
      speaker.install();
      return json(202, await speaker.status());
    },
  }),
  // A speech service's key: saved once the service has taken it; or forgotten.
  route<{ key: string }>({
    method: "PUT", path: "/api/voice/services/:service([a-z]+)/key", access: "local", body: { json: Type.Object({ key: Type.String() }) },
    async handle(context) {
      const speaker = speakerOf(context);
      await speaker.setKey(cloudService(context), context.body.key);
      return json(200, await speaker.status());
    },
  }),
  route({
    method: "DELETE", path: "/api/voice/services/:service([a-z]+)/key", access: "local",
    async handle(context) {
      const speaker = speakerOf(context);
      await speaker.removeKey(cloudService(context));
      return json(200, await speaker.status());
    },
  }),
];
