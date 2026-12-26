<p align="center">
  <img src="docs/media/icon.png" width="128" alt="Zirma's icon: a wireframe cube inside a cube">
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/wordmark-dark.png">
    <img alt="Zirma" src="docs/media/wordmark-light.png" width="150">
  </picture>
</p>

<p align="center">
  <b>An open-source personal agent that takes on the upkeep, so you can get started.</b><br>
  Calendar, todos, mail, notes, links and code, on a computer you control.
</p>

<p align="center">
  <a href="https://github.com/bruceche-cmu-F25/Zirma/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/bruceche-cmu-F25/Zirma/ci.yml?branch=zirma&label=CI&style=flat-square"></a>
  <a href="https://github.com/bruceche-cmu-F25/Zirma/tags"><img alt="Version" src="https://img.shields.io/github/v/tag/bruceche-cmu-F25/Zirma?filter=v*&sort=semver&label=version&style=flat-square&color=4967c5"></a>
  <a href="LICENSE"><img alt="Licence: Apache-2.0" src="https://img.shields.io/badge/licence-Apache--2.0-4967c5?style=flat-square"></a>
  <a href="#requirements"><img alt="Runs on macOS and Linux" src="https://img.shields.io/badge/runs%20on-macOS%20%7C%20Linux-4967c5?style=flat-square"></a>
  <a href="#requirements"><img alt="Node 24 or newer" src="https://img.shields.io/badge/Node-24%2B-4967c5?style=flat-square"></a>
</p>

<p align="center">
  <a href="https://zirma.dev"><b>zirma.dev</b></a> ·
  <a href="#what-is-in-it">What is in it</a> ·
  <a href="#run-it">Run it</a> ·
  <a href="#what-leaves-your-computer">Privacy</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#contribute">Contribute</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/today-dark.png">
  <img alt="The Today page. Zirma asks whether to move a meeting that overlaps another; under it are the hours of the day, the morning brief, events, todos, mail and what Zirma has just finished" src="docs/media/today-light.png">
</picture>

> [!NOTE]
> **Early days (0.1.x).** The author uses Zirma every day, and it changes every week. There is no signed download yet: you run it from source or build the Mac app yourself. The screenshots show made-up data.

You and Zirma share one workspace: you see the same pages, and either of you can change them. A mail it wants to send or a meeting it wants to move waits for your yes.

## You stay in control

Zirma helps you do what you decided to do. It does not hand you tasks or check up on you. Three things it holds to:

- **You know what it did.** Work shows its progress as it goes, and a finished request lists the changes it really made. If a model says "done" but changed nothing, that list is empty.
- **You decide what matters.** Sending a mail, moving a meeting or answering an invitation is a proposal: accept it, ask for a change, or say no. Deleting something for good asks first.
- **You can take it back.** What it puts in your todos, calendar and notes comes with an undo, and every note keeps its history.

Here is the same proposal on the calendar, dashed until you accept it:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/calendar-dark.png">
  <img alt="The Calendar page: a week of events, with the proposed new time for the design review drawn as a dashed block on Thursday" src="docs/media/calendar-light.png">
</picture>

## What is in it

| Page&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; | What it does |
|:---|:---|
| <img src="docs/media/icons/today.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Today** | Opens first: what waits for your answer, the hours ahead, what is due, and what Zirma has finished. |
| <img src="docs/media/icons/calendar.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Calendar** | Your Google Calendar. Type "lunch with Ana Wednesday 12:30" and it goes in, with an undo. If Zirma had to guess the hour, or something is already there, it waits as a dashed block. |
| <img src="docs/media/icons/todos.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Todos** | By day or as a board, in areas you define. A plain sentence is enough here too. |
| <img src="docs/media/icons/mail.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Mail** | Reads Gmail and points out what may need a reply. Zirma drafts one when you ask, and sends it only when you accept. |
| <img src="docs/media/icons/notes.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Notes** | Pages inside pages, stored as plain Markdown files in a folder on your disk. Ask Zirma to tidy a page, explain a passage, or turn a PDF into notes. |
| <img src="docs/media/icons/links.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Links** | What you saved from the web, in categories you can let Zirma fill. |
| <img src="docs/media/icons/automations.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Automations** | Work on a schedule, such as a morning brief. Nobody is watching those runs, so they only read or make changes you can undo; anything else becomes a proposal on Today. |
| <img src="docs/media/icons/chats.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Chats** | Every conversation, found again by what was said in it, by you and by Zirma. What Zirma knows about you is a page in Notes that you can read and edit. |
| <img src="docs/media/icons/code.svg" width="18" align="absmiddle" alt="">&nbsp;&nbsp;**Code** | A second mode for your projects: sessions with their own git worktree if you want one, a terminal and a browser beside the conversation, and three permission modes (*plan only*, *ask first*, *always allow*). |

And these are yours to change:

- **Models:** sign in to a subscription you have, or paste an API key. Each conversation can use its own.
- **Tools:** MCP servers, skills, and the web search service you prefer.
- **Voice:** dictate instead of typing, and have a reply read aloud.
- **Devices:** pair a phone or another computer and open the same workspace there, in English or Chinese.

<p>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/notes-dark.png"><img alt="A page in Notes with a table, a to-do list and a callout" src="docs/media/notes-light.png" width="73%" align="top"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="docs/media/phone-dark.png"><img alt="The Today page on a phone" src="docs/media/phone-light.png" width="24%" align="top"></picture>
</p>

## Run it

### Requirements

| You need | Details |
|:---|:---|
| **Computer** | A Mac for the app. Without the app, Linux works too. |
| **Node** | [24 or newer](https://nodejs.org) |
| **A model** | A subscription you can sign in with, or an API key. Zirma is free; the model's provider may charge you, and its terms decide whether a subscription may be used here. |
| **Google** (optional) | For Calendar and Mail: an OAuth client from your own Google Cloud project |
| **Tailscale** (optional) | For your phone and other computers: [Tailscale](https://tailscale.com) on each |
| **Dictation** (optional) | Apple silicon and [uv](https://docs.astral.sh/uv/), for a speech model that runs on your Mac |

### Start

```bash
git clone https://github.com/bruceche-cmu-F25/Zirma.git
cd Zirma
npm install
npm run desktop
```

The first start downloads Electron. Then a short walkthrough helps you set up. You can skip any step and do it later in Settings:

1. **Connect a model** (Settings → Models). Without one the pages still work by hand, but Zirma itself can do nothing.
2. **Connect Google** (Settings → Accounts), if you want Calendar and Mail. Settings takes you through making the OAuth client, in four steps.
3. **Pair your phone** (Settings → Devices), if you want it there.

`⌥Space` opens Zirma from anywhere. Closing the window stops nothing: a background service keeps working and starts again when you log in.

**On Linux,** run `npm start` instead of `npm run desktop`, and open http://127.0.0.1:7491 in a browser.

More: [other ways to run it](docs/how-it-works.md#other-ways-to-run-it) · [where your data lives](docs/how-it-works.md#where-your-data-lives) · [removing the background service](docs/how-it-works.md#removing-the-background-service)

## What leaves your computer

Zirma has no server of its own. Your data stays in folders on your computer, and on a Mac your sign-ins and keys stay in the keychain. What goes out goes to services you connected:

- **The model you chose** gets what a request needs, such as your message and the pages, events or mail it reads to answer.
- **Google**, your MCP servers, the web search service and a cloud voice get what you use them for.
- **Your other devices** reach your computer over your own Tailscale network, after pairing with a one-time code. You can remove a device at any time.

An everyday conversation cannot change files on your computer or run commands. A Code session can, and in *always allow* it does so without asking, with your own account's access: there is no sandbox yet. [What asks first](docs/how-it-works.md#what-asks-first) has the rules.

## How it works

One **home node** on your computer keeps your data and does the work. The Mac app, a browser tab and your phone are windows onto it. [How Zirma works](docs/how-it-works.md) has the rest: a diagram, where the code is, and the commands for development.

## Not there yet

- A signed, notarized download.
- A sandbox for the commands a Code session runs.
- Mail and calendars from anyone but Google.
- A desktop app for anything but the Mac.
- Goal mode, a place of its own for each long-term thing. It is being built on the [`feat/goals`](https://github.com/bruceche-cmu-F25/Zirma/tree/feat/goals) branch.

## Contribute

- **Something broken or missing?** [Open an issue](https://github.com/bruceche-cmu-F25/Zirma/issues). Say what you did, what you expected and what happened, and leave out anything private.
- **Want to change the code?** Read [AGENTS.md](AGENTS.md) first; it is short, and it is for people and coding agents alike. A large feature starts as a design doc, before any code.
- **Found a security problem?** Please keep the details out of a public issue. Open one that only says you found something, and we will agree on a private way to talk.

## The name

Zirma (say *ZEER-ma*) is a city in Italo Calvino's *Invisible Cities*. The assistant is called Zirma too, until you give it another name in Settings → Voice.

## Thanks

Zirma is built on [Pi](https://github.com/earendil-works/pi) by Mario Zechner, and borrows from [pi-web](https://github.com/agegr/pi-web) by agegr and [pi-web-access](https://github.com/nicobailon/pi-web-access) by Nico Bailon. The wordmark is set in [Geist](https://github.com/vercel/geist-font) Serif. [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) lists the sources and their licences.

## Licence

[Apache-2.0](LICENSE). Versions up to v0.1.15 were MIT.
