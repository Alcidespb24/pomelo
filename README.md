# Pomelo

A small 3D companion for Claude Code. It lives beside the message box, walks along its top edge, and shows how the session is going.

![Pomelo's 14 moods](docs/moods.png)

Its mood comes from what the session does: tool calls, errors, tests, edits, your corrections, how full the context is. It never comes from what the model says it feels. Each mood shows its reason in a few words, and when the signs are unclear, Pomelo stays calm.

## Install

In a terminal session:

```
/plugin install pal --marketplace Alcidespb24/pomelo
```

From a shell:

```
claude plugin install pal --marketplace Alcidespb24/pomelo
```

In the desktop app: **+** next to the prompt box, **Plugins**, **Add marketplace** with `Alcidespb24/pomelo`, then **Add plugin**.

## What it does

- **Three characters:** a sprout, a fox and a robot. Click one, pet it, pick it up, throw it.
- **It keeps off your text.** It walks only where nothing is written, and stays in its corner when there is no room.
- **It stands still** when the window has no focus or you prefer reduced motion.
- **The panel** shows it large in a scene for each mood, with a curve of how the session went and a list of the hard moments.
- **When things go badly** the panel offers a message that could help. One click puts it in your prompt box. It is never sent for you.

<img src="docs/panel.png" width="420" alt="The panel: a scene with the mood and its reason, a message that could help, the session's curve and its hard moments">

## Commands

| Command | What it does |
| --- | --- |
| `/pal` | Opens the panel |
| `/pal name Bola` | Renames it |
| `/pal look sprout`, `fox` or `robot` | Changes the character |
| `/pal corner` | Keeps it in its corner |
| `/pal walk` | Lets it walk again |

## Moods

| Mood | When |
| --- | --- |
| proud | a check passed after several failed tries, or a pull request was opened or merged |
| confident | a check passed in the last 5 minutes |
| relieved | a check that failed passes now |
| curious | it reads several things in a row, or a check passed in a way worth a look |
| focused | a step is running |
| calm | nothing runs and nothing stands out |
| waiting | Claude needs your answer or your permission |
| asleep | nothing happened for 5 minutes |
| tired | the context is nearly full, or was just compacted |
| sorry | you corrected the work |
| confused | the same error 3 times, or still there after 2 edits |
| anxious | the same error 4 times, or still there after 3 edits; or a risky command ran |
| stressed | the same error after 4 edits, or several things keep failing |
| spiraling | the same call and error 6 times, the same error after 6 edits, or two failing calls in turns |

## Try it

- **A failing test.** Ask Claude: `Run the tests and fix what fails.` Pomelo is focused while they run, confused when the same error comes back a third time, and relieved when they pass.
- **A session that goes in circles.** When the same command keeps failing with the same error, click Pomelo or type `/pal`. The panel says what repeated and offers a message such as "Pause before the next edit..." with a button that puts it in your prompt box.
- **Make it yours.** Type `/pal look fox`, then `/pal name Rio`.

## What it reads and keeps

Pomelo runs on your machine and makes no network requests. It never blocks or changes a tool call or a prompt.

| | |
| --- | --- |
| Reads | tool calls and their results, how full the context is, when a turn starts and ends, and your prompts, only to tell whether you corrected the work or asked for something risky |
| Keeps in the session | the moods with their reasons and times, counts, short names of steps such as `npm run build` or `Edit cart.ts`, and hashes of errors and file paths; not your prompts, file contents or command output |
| Keeps between sessions | its name, its character and whether it stays in its corner |
| Changes | your prompt box, only when you click **Put in my prompt box**; it reads your draft to add the message after it |

## Turn it off

```
claude plugin disable pal@pomelo
```

## Development

```
claude plugin validate .
claude plugin test .
```

`hooks/moods.ts` turns events into moods, `hooks/walker.ts` moves the small figure, `hooks/raster.ts` and `hooks/body.ts` draw it, `hooks/scene.ts` draws the panel's pictures, and `hooks/register.tsx` ties them together.

Built and tested on Claude Code 2.1.357 on Windows. In the terminal the panel shows a text face in place of the scenes.

## Help

Questions and bugs: [open an issue](https://github.com/Alcidespb24/pomelo/issues).

## License

MIT
