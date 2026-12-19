/** One reading of a proposal wherever a yes runs all of it. Older proposals can have truncated detail, so
 * read mail and replacements from the pinned operation itself. Keep plain text literal, including URLs. */
import type { ProposalStep } from "@zirma/protocol";
import type { SendInput } from "@zirma/module-mail/types";
import { t } from "../i18n/index.ts";
import { Linked } from "../markdown/Linked.tsx";

function detailOf(step: ProposalStep): string | undefined {
  if (step.op === "mail.send") {
    const mail = step.input as SendInput;
    if (Array.isArray(mail?.to) && Array.isArray(mail.cc) && mail.body) return [
      `${t("mail.from")} ${mail.account}`, `${t("mail.to")} ${mail.to.join(", ")}`,
      ...(mail.cc.length ? [`${t("mail.cc")} ${mail.cc.join(", ")}`] : []),
      `${t("mail.subject")} ${mail.subject || t("mail.nosubject")}`, "", mail.body,
    ].join("\n");
  }
  if (step.op === "note.edit") {
    const edit = step.input as { find: string; replace: string };
    if (edit?.find && typeof edit.replace === "string") return `- ${edit.find}\n+ ${edit.replace}`;
  }
  if (step.op === "calendar.add") {
    const event = step.input as { location?: string; notes?: string };
    return [event?.location, event?.notes, step.detail].filter(Boolean).join("\n");
  }
  return step.detail;
}

/** A compact row or a bar showing only previews cannot approve additional detail. */
export function needsDetails(step: ProposalStep): boolean {
  return step.op === "mail.send" || step.op === "note.edit" || !!detailOf(step);
}

export function ProposalSteps({ steps }: { steps: readonly ProposalStep[] }) {
  return (
    <ol className="proposal-steps">{steps.map((step, n) => {
      const detail = detailOf(step);
      // biome-ignore lint/suspicious/noArrayIndexKey: steps have no ids and keep their order
      return <li key={n}><Linked text={step.preview} />{detail && <pre className="step-detail">{detail}</pre>}</li>;
    })}</ol>
  );
}
