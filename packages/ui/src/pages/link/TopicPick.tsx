/** Choosing the category a link goes under: on an open card, and as a pill in the field a new link is saved from. */
import { useState } from "react";
import type { Area } from "@zirma/protocol";
import type { Topic } from "@zirma/module-links/types";
import { topicChain, topicTree } from "@zirma/module-links/tree";
import { Pill } from "../../shell/AddBar.tsx";
import { t } from "../../i18n/index.ts";
import { Select } from "../../shell/Select.tsx";

/** A topic chooser: the user's topics, none, or a new one named on the spot. */
export function TopicPick({ topics, areas, value, disabled, label, onPick }: {
  topics: Topic[]; areas: Area[]; value: string; disabled?: boolean; label: string; onPick(choice: { topicId: string } | { topic: string }): void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  if (naming) {
    const done = () => { const next = name.trim(); setNaming(false); setName(""); if (next) onPick({ topic: next }); };
    return (
      <input className="lk-pick lk-new" autoFocus value={name} maxLength={60} placeholder={t("links.topic.name")} aria-label={t("links.topic.name")}
        onChange={(event) => setName(event.target.value)} onBlur={done}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); done(); } if (event.key === "Escape") { setNaming(false); setName(""); } }} />
    );
  }
  const areaName = (id: string | undefined) => areas.find((area) => area.id === id)?.name;
  return (
    <Select className="lk-pick" value={value} disabled={disabled} label={label}
      onChange={(next) => { if (next === NEW_TOPIC) setNaming(true); else onPick({ topicId: next }); }}
      options={topicChoices(topics, areaName)} />
  );
}

/** The menu's value for 「new topic」: no topic id has this shape. */
const NEW_TOPIC = "+";
function topicChoices(topics: Topic[], areaName: (id: string | undefined) => string | undefined, none = t("links.topic.none")) {
  const tree = topicTree(topics);
  const path = (topic: Topic) => {
    const chain = topicChain(tree, topic.id);
    return [areaName(chain[0]?.area), ...chain.map((step) => step.name)].filter(Boolean).join(" › ");
  };
  return [
    { value: "", label: none },
    ...topics.map((topic) => ({ value: topic.id, label: path(topic) })).sort((a, b) => a.label.localeCompare(b.label)),
    { value: NEW_TOPIC, label: t("links.topic.new") },
  ];
}

/** The topic a new link goes under, as a pill in the add bar: none, one of the user's, or a new one named there. With
 * auto-file on (`auto`), none says so: Zirma will file it. */
export function TopicPill({ topics, areas, pick, auto, onPick }: {
  topics: Topic[]; areas: Area[]; pick: { topicId: string } | { topic: string }; auto: boolean; onPick(choice: { topicId: string } | { topic: string }): void;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  if (naming) {
    const done = () => { const next = name.trim(); setNaming(false); setName(""); if (next) onPick({ topic: next }); };
    return (
      <input className="add-new" autoFocus value={name} maxLength={60} placeholder={t("links.topic.name")} aria-label={t("links.topic.name")}
        onChange={(event) => setName(event.target.value)} onBlur={done}
        onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); done(); } if (event.key === "Escape") { setNaming(false); setName(""); } }} />
    );
  }
  const chosen = "topicId" in pick ? topics.find((topic) => topic.id === pick.topicId) : undefined;
  const k = chosen ? areas.find((area) => area.id === chosen.area)?.k : "zirma";
  const none = auto ? t("links.topic.auto") : t("links.topic.none");
  const text = "topic" in pick ? `${pick.topic} · ${t("links.topic.isNew")}` : chosen?.name ?? none;
  const areaName = (id: string | undefined) => areas.find((area) => area.id === id)?.name;
  return (
    <Pill icon="tag" text={text} set={"topic" in pick || !!chosen} k={k} label={t("links.topic.pick")} onClear={() => onPick({ topicId: "" })}>
      <Select cover value={"topicId" in pick ? pick.topicId : ""} label={t("links.topic.pick")}
        onChange={(next) => { if (next === NEW_TOPIC) setNaming(true); else onPick({ topicId: next }); }}
        options={topicChoices(topics, areaName, none)} />
    </Pill>
  );
}
