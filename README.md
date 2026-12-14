# Agent analytics

An Acorn plugin that judges each recent agent session as **OK**, **Watch**, or **Struggling**, and
says why in plain words. It lists the sessions that need a look in the workspace's left rail, with
panels beside the list, and marks struggling sessions and tasks where you already look.

It holds opinions only. Every number it judges comes from the agents plugin's **Agent session
totals** source. It stores nothing, ships no client bundle, and spends no model tokens.

## What it adds

| Contribution | What you see |
| --- | --- |
| Data source **Agent session health** | One row per session, judged, with five starter panels |
| Rail source **Agent analytics** | This workspace's sessions that need a look in the last seven days, worst first, with up to six panels beside the list |
| Marks on `agents:session` | A **Watch** or **Struggling** mark on a session in Agent Center and the Agent pane, with every reason as detail |
| Marks on `core:task` | A mark on a task in the rail while one of its sessions is struggling |

Everything but the panels also draws in the terminal client.

## The judgment

`src/health.ts` holds the rules. Each reads one fact from the session's totals:

| Fact | Watch at | Struggling at | Reason text |
| --- | --- | --- | --- |
| `longestFailureRun` | 3 | 5 | "5 failed tool calls in a row, in turn 12" |
| `repeatedCalls` | 1 | 3 | "Repeated the same call 4 times, in turn 7" |
| `failedTurns` | 1 | 2 | "2 turns ended in an error" |
| `maxFilesRewritten` | 2 | none | "Rewrote 3 files three or more times in one turn" |
| `contextPeak` | 90% | none | "Context reached 96%" |

A session's health is its worst reason's level, and **OK** with no reasons. The main reason is the
first reason at that level, in the table's order.

- `repeatedCalls` counts from the third identical call in a row, so 1 means three calls. It's the
  most in any one turn. The text adds two back, so a turn with two separate runs reads as one
  longer run.
- `failedTurns` counts turns that failed or were interrupted.
- `maxFilesRewritten` is the most files in one turn that took three or more edits.
- Time spent waiting on you isn't a reason, because it describes you, not the agent. The agents
  sources' own panels show it.

The outcome is a second judgment, from the task's status and the session's change requests:

| Outcome | When |
| --- | --- |
| **In progress** | The task is active |
| **Change request** | The task is archived, and this session attached at least one change request |
| **No change request** | The task is archived, and this session attached none |
| **Cancelled** | The task was cancelled |

**Change request** doesn't mean the change merged. Acorn's session totals don't know
that.

## How it reads

- The rail list reads the open workspace's sessions each time the host asks, and keeps up to 50.
- Marks requests name sessions or tasks and no workspace, so both read every session on the Node
  once and hold the read in memory. Only sessions active in the last 14 days get a mark. The plugin
  drops the held read when a turn finishes, then asks the host to read its marks again at most once
  every five seconds. A held read expires after five minutes anyway.
- A mark's detail links each reason that names a turn to the call where the run started.
- Every read takes the newest 5,000 sessions in its scope, the most a derived source's input reads.
  A larger history reports an incomplete page, and its oldest sessions go unjudged.

## What it leaves out

- A score out of 100. Health is three levels with the reasons spelled out.
- Settings. The thresholds are the constants at the top of `src/health.ts`. Change them there.
- Whether a change request merged, and sessions run outside Acorn.

## Build and install

`acorn-plugin-sdk` and `acorn-plugin-types` aren't on npm, so `packs/` holds packed copies of
both, at SDK 1.2.0. To move to a newer SDK, pack both from an Acorn checkout with
`pnpm --filter acorn-plugin-sdk pack` and `pnpm --filter acorn-plugin-types pack`, replace the files in
`packs/`, and update the file names in `package.json`. Then run `npm install`.

To build it, in this folder:

```sh
npm install
npm test
npm run build
```

The build writes `dist/node.js` and rewrites the manifest's data source entry from `src/source.ts`.

Install the folder from **Settings › Plugins › Install… › Local folder**. Approve **Reads your data**,
which reads Agent session totals from Agents. Then open **Agent analytics** in the left rail.

The plugin needs the agents plugin with its **Agent session totals** source, and the core changes in
SDK 1.2.0: a rail row can name its task, and a derived row opens its input record's task.

```text
acorn-plugin.json      the manifest, rewritten by the build
src/health.ts          the judgment, pure
src/source.ts          the derived source, its starters, and reading it back
src/marks.ts           both marks routes' answers and the held read
src/rail.ts            the rail's rows
src/index.ts           the Node entry: serves the source and routes, and subscribes
scripts/manifest.mjs   rewrites the manifest's source entry on each build
```
