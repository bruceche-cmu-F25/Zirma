/** 「朗读」 under one of Zirma's replies: says it out loud; pressed again, stops. Not shown when muted. */
import { Icon } from "../shell/icons.tsx";
import { t } from "@zirma/words/dict";
import { forSpeech, say, stopSpeaking, useSpeaking, useVoiceSettings } from "./voice.ts";
import { useClient } from "../client.tsx";

export function ReadAloud({ id, text }: { id: string; text: string }) {
  const api = useClient();
  const speaking = useSpeaking() === id;
  if (useVoiceSettings().muted) return null;
  return (
    <button
      type="button" className="read-aloud" data-speaking={speaking || undefined}
      aria-label={speaking ? t("voice.stopReading") : t("voice.read")} title={speaking ? t("voice.stopReading") : t("voice.read")}
      onClick={() => { if (speaking) stopSpeaking(id); else void say(api, forSpeech(text), { key: id }); }}
    >
      <Icon name={speaking ? "stop" : "speaker"} />
    </button>
  );
}
