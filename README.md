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

## What it reads and keeps

Pomelo watches the session's events on your machine and makes no network requests. It stores its name, character and corner setting, and keeps the session's moods with their reasons in the session itself.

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

## License

MIT
