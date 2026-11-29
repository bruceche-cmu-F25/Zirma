/** What a run read of the mail, from what `mail_list` and `mail_read` said (the record of a run's sources, shown under
 * a brief): the messages it opened, never their words. The formats read here are this module's own. */
import type { ToolRead } from "@zirma/module-kit";

type ReadMail = { id: string; from: string; subject: string };

export const mailReads = {
  tools: ["mail_list", "mail_read"],
  /** The messages opened; an empty list when the inbox was read and none was opened; null when it was not read. */
  read(reads: readonly ToolRead[]): { mail: ReadMail[] | null } {
    let listed = false;
    const opened = new Map<string, ReadMail>();
    for (const { name, args, text } of reads) {
      if (name === "mail_list" && /^(?:No mail matches\.|\[[\w-]+\] )/.test(text) && !/^Could not read /m.test(text)) listed = true;
      else if (name === "mail_read" && typeof args.id === "string" && /^[\w-]{1,64}$/.test(args.id)) {
        const header = /^From: (.+)\nTo: [^\n]*\nDate: [^\n]+\nSubject: ([^\n]+)/.exec(text);
        if (header) opened.set(args.id, { id: args.id, from: header[1], subject: header[2] });
      }
    }
    return { mail: opened.size ? [...opened.values()] : listed ? [] : null };
  },
};
