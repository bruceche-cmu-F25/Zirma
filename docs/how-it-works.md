# How Zirma works

For anyone who wants to look under the hood. To install and use Zirma, the [README](../README.md) is enough.

- [The parts](#the-parts)
- [What it holds to](#what-it-holds-to)
- [What asks first](#what-asks-first)
- [Where the code is](#where-the-code-is)
- [Other ways to run it](#other-ways-to-run-it)
- [Where your data lives](#where-your-data-lives)
- [Removing the background service](#removing-the-background-service)
- [Development commands](#development-commands)

## The parts

One **home node** on your computer holds your world: its state, and a log of what happened. The Mac app, a browser tab and your phone are windows onto it. Models, voices, connectors and modules plug into it, so you can swap a model without losing anything.

```mermaid
flowchart TB
  subgraph windows["Windows onto it"]
    direction LR
    mac["Mac app"]
    browser["Browser"]
    phone["Phone, over Tailscale"]
    mac ~~~ browser ~~~ phone
  end
  subgraph home["Home node, on your computer"]
    direction LR
    runs["Runs, permissions, receipts"]
    modules["Todo, calendar, mail, notes, links"]
    world[("World: state and event log")]
    runs --> modules --> world
  end
  subgraph outside["What you connect"]
    direction LR
    model["Your model"]
    google["Google"]
    mcp["MCP servers"]
    web["Web search"]
    model ~~~ google ~~~ mcp ~~~ web
  end
  windows <--> home
  home <--> outside
```

## What it holds to

- **A request becomes a run.** Sending one returns at once, and you can write more while it works.
- **A change and its receipt are written together,** in one transaction.
- **Sending twice is safe.** Every command carries an id, and a repeat gets the first result.
- **A crash does not repeat work.** A request cut off midway is marked *interrupted*, and you choose whether to continue it.

## What asks first

An everyday conversation cannot change files on your computer or run commands, and it asks before it reads one. A connector's tool asks too, unless the connector says it only reads. You can allow a folder for one conversation, or a tool for good.

A Code session follows the mode you pick. In *always allow*, commands run without asking and with your own account's access: there is no sandbox yet.

An automation runs with nobody watching, so it only reads or makes changes you can undo. Anything else it wants becomes a proposal on Today.

## Where the code is

```text
packages/core        the world (events, state), runs, permissions, notices, settings
packages/module-kit  what a module is: its operations, agent tools and permission levels
packages/engine-pi   the agent engine, on Pi: model sign-in, MCP servers, skills
packages/server      the home node: HTTP and event stream, pairing, voice, web access, CLI
packages/protocol    the types a client and the home node share
packages/words       what Zirma says, in English and Chinese
packages/ui          the interface every device opens (React, Vite)
packages/desktop     the Mac app (Electron): windows, menu bar, hotkey, background service
modules/             todo, calendar, mail, notes, links: each one a module on the kit
```

The full design is in [ARCHITECTURE.md](ARCHITECTURE.md), and each large feature has a design doc in [design](design/README.md). Both are written in Chinese.

## Other ways to run it

`npm run desktop` starts the Mac app from source; macOS then calls it "Electron".

**Without the Mac app.** `npm start` builds the interface and serves it at http://127.0.0.1:7491. This works on Linux too, where keys are kept in a file only you can read instead of a keychain.

**As a real app.** `npm run install:mac` builds `Zirma.app` from your last commit, runs the tests, and puts it in `/Applications`. `npm run package:mac` makes the app and a disk image without installing it (start `npm run desktop` once before, so Electron is there). Builds are not notarized, so on another Mac the first launch needs your approval in System Settings. More in [packaging.md](packaging.md) (in Chinese).

## Where your data lives

What you run from source and the installed app never share data:

| | From source (development) | Installed `Zirma.app` (production) |
|---|---|---|
| Data | `~/Library/Application Support/Zirma Dev/` | `~/Library/Application Support/Zirma/` |
| Notes, unless you pick another folder | `notes/` in the data folder | `~/Documents/notes/` |
| Port | 7491 | 7480 |
| Keychain service | `Zirma Dev` | `Zirma` |
| Background service | `zirma.home-node.dev` | `zirma.home-node` |

These are the Mac's. On Linux the data folder is `~/.local/share/zirma-dev/`, or the same name under `$XDG_DATA_HOME`.

## Removing the background service

On a Mac, for a source checkout, quit the app and run:

```bash
launchctl bootout gui/$(id -u)/zirma.home-node.dev; rm ~/Library/LaunchAgents/zirma.home-node.dev.plist
```

Your data stays where it is.

## Development commands

```bash
npm test             # every package and module
npm run typecheck
npm run lint
npm run trial        # a throwaway home node on a new, empty world (port 7520)
npm run dev:ui       # the interface with hot reload, on the trial node: http://127.0.0.1:5173
npm run prototype    # the clickable design prototypes: http://127.0.0.1:4173
```

Use the trial node to try things: it touches neither your data nor your keychain.

Before you change anything, read [AGENTS.md](../AGENTS.md). Each task gets its own branch from `zirma` and comes back as one pull request ([WORKFLOW.md](WORKFLOW.md), in Chinese).
