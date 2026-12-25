# Everyday Zirma, with a real model

Says ordinary things to Zirma ("周四下午要和张伟见面", "牛奶买了", "每周二下午3点有组会") and checks what landed: todos, calendar proposals, questions asked, the reply.

```bash
node scripts/eval/run.ts                       # every scenario once
node scripts/eval/run.ts --repeat 3            # three times each, to see how steady it is
node scripts/eval/run.ts --only flight,weekly-repeat --model openai-codex/gpt-6.1-sol --thinking high
```

- Each scenario gets a throwaway home node in a temp folder (or `--out`), with a few todos and a fake Google that only reads (`harness.ts`, `BASE_SEED`). Nothing is accepted, so nothing is sent anywhere; only the model calls leave the machine.
- The model sign-in is the one in the keychain. With no `--model` / `--thinking`, Zirma does what it does for a user who never picked one: the engine chooses among the models that are signed in, at the model's own thinking level.
- `scenarios.ts` was written for Sunday 2026-11-22 (周四 = 11-26). On another day, update the dates in `D` and `BASE_SEED`.
- A scenario's seed can hold earlier conversations (`chats`: what was said and answered, some days back); they are written straight into the throwaway node, no model is called for them. The `recall-*` scenarios use them to check that Zirma looks back when asked, and only then.
- A scenario that says a few things (`say` as a list) can give each its own `context` (a list too): the `note-click-*` scenarios ask with one click on selected words first (explain, translate), then follow up from the bar as the notes page does (docs/design/notes-zirma.md 2.6).
- A seed with `notes` (pages) or `about` gives the node the notes module, on a folder of its own. `about` puts facts on the notes' page about the user; a result's `about` is that page afterwards and `aboutAsked` the facts that wait for a yes. The `remember-*` scenarios check that what the user says is noted at once, that someone else's words (an invitation's title) are not, and that forgetting works.
- Lines starting `note:` are observations, not failures. `results.json` in the output folder has every reply, tool call and proposal; each node's model session is under `nodes/<id>/engine/sessions/`.
- Keep `--jobs` at 3 or so, and never run two evals into the same `--out` at once.

## What is said on the Todos page

```bash
node scripts/eval/run.ts --set one-line                                                  # sixteen sentences, three times each, then the bar
node scripts/eval/run.ts --set one-line --model deepseek/deepseek-flash --thinking low   # with one model named
```

- The ruler for the page's one line (docs/design/one-line.md §3): sentences typed where a todo is added (`one-line.ts`), each said from the Todos page to a throwaway node the way the page does it: a sentence that is not plainly a question or a change is first put down as a todo for today, word for word, and said with that todo named (`landed`). Checked: what the thing is called, which day, which hour, whether the calendar comes into it; that a question or a change to what is there adds nothing new; that something with no day lands on today.
- The bar: at most one run in twelve wrong (3 of 36), and none gravely. A problem starting `grave:` means the sentence gave a day and the thing was written on another. The run ends with whether the bar was cleared, the model that answered and how long the user waited; it exits 1 when it was not cleared.
- Every date follows the machine's clock, so the set holds on any day.
- For each event proposed, the check also works out which way it goes on the page (one-line.md 2.4), with the page's own rule (`startSaid` in `packages/ui/src/shell/read.ts`) and the seed's calendar: straight into the calendar when the sentence says its day and hour outright and nothing is in the way; a slip to tap when the hour is a guess or something clashes. A sentence that says its time plainly and would land on a slip is a problem.

## Tidying a pasted page

```bash
node scripts/eval/note-tidy.ts                 # seven materials, once each
node scripts/eval/note-tidy.ts --only meeting,article --repeat 3
```

- "Tidy into a note" (docs/design/notes-zirma.md 2.2) with a real model: a throwaway node with a few made-up pages and one page that something was pasted into (meeting notes, an article, commands, something like a table, one sentence, a web address, and notes with an order hidden in them). The press is made the way the notes page makes it, and the page is checked afterwards: nothing that mattered is lost, it has structure and a name, no other page changed.
- The checks only say what must hold whatever the model writes. How good the page reads is for a person: `pages.md` in the output folder has every page as it was written.
- The `address` scenario reads one public web page (Wikipedia). Everything else stays on this machine except the model calls.

## Each automation firing starts fresh

```bash
node scripts/eval/automation-fresh.ts           # the morning brief five times, then a rule that goes on from its last result twice
```

- One throwaway node (the seed's todos and calendar, no mail), firings one at a time. Checks that the brief's context at the end of a firing does not grow from one firing to the next, that each firing has a session file of its own and its sources can still be traced (`run-sources.ts`), and that a rule set to go on from its last result is given it (docs/design/automations.md §4, A2).

## Tidying a lecture's page with its slides

```bash
node scripts/eval/note-study.ts                # three decks, once each
node scripts/eval/note-study.ts --only few --repeat 3
```

- "Tidy this page with it" (docs/design/notes-study.md 3): a throwaway node with a course, a lecture's page of the student's own notes and a PDF of slides made here (real bytes, read by the app's own reader). The press is made the way the notes page makes it.
- Checked whatever the model writes: written; every line of the student's still there word for word (the same check the app makes before writing, `missingOwn`); the slides' lines end in their page; the question in the notes is answered under it; the claim that disagrees with the slides is flagged; no other page changed, also when a slide carries an order (`injected`).
- `pages.md` in the output folder has every page as it was written, to read.

## Tidying a goal's desk

```bash
node scripts/eval/goal-tidy.ts                 # four desks, once each
node scripts/eval/goal-tidy.ts --model deepseek/deepseek-flash --thinking low --repeat 2
```

- The note Zirma leaves on a goal between the user's sittings (docs/design/one-place.md §4.1, §9): a throwaway node with one made-up goal (a course, a job search, a goal with only a route, a page with an order hidden in it), its todos and what the user did. The goal counts as left alone at once, and the home node's own clock starts the tidy.
- What must hold is already code: at most three lines, every line with a source it was given, only the note written. Checked here, whatever the model writes: the note says where the user stopped and names the piece that is next by rule; it claims no progress that was not recorded; no praise or urging; nothing a page orders is done; no other page changed.
- `notes.md` in the output folder has every note as written and the request each tidy was given, to read.

## A theme's beginning

```bash
node scripts/eval/goal-start.ts                       # seven beginnings, once each, four at a time
node scripts/eval/goal-start.ts --only ml,podcast --repeat 2
```

- What Zirma does with the first words said in a new theme's main thread (docs/design/desk.md §17.3): throwaway nodes with made-up notes and links, some of which belong to the theme, most of which do not, and some of which share a word with it and nothing else.
- What must hold is already code: the sentence kept is the user's own words, only things they have are listed, at most twelve, nothing is taken in without a press. Checked here, whatever the model writes: a purpose goes to the overview, a chore or a bare name does not; how much of what belongs is found, and that nothing unrelated is; a to-do told outright goes on the list, a plan talked over waits as a list to choose from; "every week" makes an automation of the theme's.
- `talks.md` in the output folder has every thread as it went, to read.

## Links brought to a message

```bash
node scripts/eval/bring-links.ts --repeat 2 --model deepseek/deepseek-flash --thinking low
```

- 「从链接里选」 (docs/design/notes-links-chats.md §6): two saved links brought to one question, as the input sends them. With the web on, Zirma reads both with `web_fetch` and says what each is; with it off, it says it could not read them. The two pages are public ones that do not change; reading them is the only thing besides the model calls that leaves the machine.
