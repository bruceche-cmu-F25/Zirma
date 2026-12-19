/** `==words==` as highlighted words while reading (docs/design/notes-links-chats.md §3): a micromark text construct
 * and its mdast side. Not CommonMark, but the highlight many Markdown apps read; without it the equals signs would be
 * words, and a highlight made in the editor would not read back as one. Exactly two `=` open and close; inside code it
 * is not a highlight (code is read before text).
 *
 * Adapted from micromark-extension-gfm-strikethrough 2.1.0, `lib/syntax.js` (the `~~` sequence, its open and close
 * flags, and pairing them in `resolveAll`), MIT, © 2020 Titus Wormer. Changed: `=` in place of `~`, never a single
 * marker, looser open and close flags, and the three small helpers it imports written out here. */
import type { Code, Effects, Event, Extension, Resolver, State, Token, TokenizeContext } from "micromark-util-types";
import type { CompileContext, Extension as FromMarkdownExtension, Token as MdastToken } from "mdast-util-from-markdown";

const EQUALS = 61;

/** White space, a line ending or nothing (micromark's codes below zero are line endings, tabs and virtual spaces;
 * null is the start or the end). */
function isSpace(code: Code): boolean {
  return code === null || code < 0 || /\s/u.test(String.fromCodePoint(code));
}

type Flagged = Token & { _open?: boolean; _close?: boolean };

function resolveAllHighlight(events: Event[], context: TokenizeContext): Event[] {
  let index = -1;
  while (++index < events.length) {
    const closer = events[index][1] as Flagged;
    if (events[index][0] !== "enter" || (closer.type as string) !== "highlightSequenceTemporary" || !closer._close) continue;
    let open = index;
    while (open--) {
      const opener = events[open][1] as Flagged;
      if (events[open][0] !== "exit" || (opener.type as string) !== "highlightSequenceTemporary" || !opener._open) continue;
      closer.type = "highlightSequence" as never;
      opener.type = "highlightSequence" as never;
      const highlight = { type: "highlight", start: { ...opener.start }, end: { ...closer.end } } as unknown as Token;
      const text = { type: "highlightText", start: { ...opener.end }, end: { ...closer.start } } as unknown as Token;
      const between = events.slice(open + 1, index);
      // What is between is resolved now (emphasis inside a highlight), as micromark resolves inside a link's words.
      const called: Resolver[] = [];
      let inner = between;
      for (const construct of context.parser.constructs.insideSpan.null ?? []) {
        const resolve = construct.resolveAll;
        if (resolve && !called.includes(resolve)) { inner = resolve(inner, context); called.push(resolve); }
      }
      const next: Event[] = [
        ["enter", highlight, context], ["enter", opener, context], ["exit", opener, context], ["enter", text, context],
        ...inner,
        ["exit", text, context], ["enter", closer, context], ["exit", closer, context], ["exit", highlight, context],
      ];
      events.splice(open - 1, index - open + 3, ...next);
      index = open + next.length - 2;
      break;
    }
  }
  for (const event of events) if ((event[1].type as string) === "highlightSequenceTemporary") event[1].type = "data";
  return events;
}

function tokenizeHighlight(this: TokenizeContext, effects: Effects, ok: State, nok: State): State {
  const previous = this.previous;
  const events = this.events;
  let size = 0;
  const more: State = (code) => {
    const before = previous;
    if (code === EQUALS) {
      if (size > 1) return nok(code);
      effects.consume(code);
      size++;
      return more;
    }
    if (size < 2) return nok(code);
    const token = effects.exit("highlightSequenceTemporary" as never) as Flagged;
    // Looser than `**`: a sequence opens before anything but white space and closes after anything but white space,
    // so `字==。==字` is a highlight too (by `**`'s rules a mark next to CJK punctuation would stay two equals signs).
    token._open = !isSpace(code);
    token._close = !isSpace(before);
    return ok(code);
  };
  return (code) => {
    // A third `=` right after two is not the start of another sequence, unless the one before was escaped.
    if (previous === EQUALS && events[events.length - 1][1].type !== "characterEscape") return nok(code);
    effects.enter("highlightSequenceTemporary" as never);
    return more(code);
  };
}

const construct = { name: "highlight", tokenize: tokenizeHighlight, resolveAll: resolveAllHighlight };

/** The syntax. */
export const highlightSyntax: Extension = {
  text: { [EQUALS]: construct },
  insideSpan: { null: [construct] },
  attentionMarkers: { null: [EQUALS] },
} as unknown as Extension;

/** The tree: a `highlight` node around its words. */
export interface HighlightNode {
  type: "highlight";
  children: unknown[];
  position?: { start: { offset?: number }; end: { offset?: number } };
}

export const highlightFromMarkdown: FromMarkdownExtension = {
  canContainEols: ["highlight"],
  enter: {
    highlight(this: CompileContext, token: MdastToken) {
      this.enter({ type: "highlight", children: [] } as never, token);
    },
  },
  exit: {
    highlight(this: CompileContext, token: MdastToken) {
      this.exit(token);
    },
  },
};
