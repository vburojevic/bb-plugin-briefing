---
name: briefing
description: Read the Briefing digest of what needs the person across bb (threads waiting or failed, pull requests to act on, account headroom, failed automations, and installed plugins such as Admiral, Collective, Heatseeker, vstack and Argus) with `bb briefing`, and show it as an Iris card. Use when the person asks status?, all done?, so?, what needs me, what happened overnight, morning or evening briefing, or what is waiting.
---

# Briefing

The Briefing plugin writes one snapshot of what needs the person across bb, at the briefing times (07:30 and 18:00 local by default) and on demand. It only reads; it never answers, merges or retries anything.

## Commands

| Command | What it does |
|---|---|
| `bb briefing` or `bb briefing show [--json]` | The latest briefing as text (writes one if there is none) |
| `bb briefing refresh [--json]` | Write a new briefing now |
| `bb briefing card` | The latest briefing as a ```iris block with its values written in |
| `bb briefing card --live` | An ```iris block that reads `plugin:briefing/latest` and stays current |
| `bb briefing schedule` | The briefing times and the next one |

## Showing it

- For "status?", "what needs me" and similar, run `bb briefing refresh`, give the verdict in one sentence, then paste the block from `bb briefing card` as is. Do not retype its numbers.
- In a card of your own, read the feed with `load("plugin:briefing/latest")`: `{ title, headline, needsYou, generatedAt, nextAt, sections: [{ id, label, icon, kind, state, tone, headline, count, value, valueLabel, needsYou, items: [{ title, detail, tone, at, threadId, url }] }] }`.
- Section `state` is `ok`, `quiet` (nothing to report), `absent` (plugin not installed or turned off) or `unavailable` (could not be read this time). Leave `absent` sections out. Never present `unavailable` as zero.
- Items with a `threadId` belong to a bb thread; refer to them as `@thread:<id>`.

## Settings

`bb plugin config briefing set <key> <value>`:

| Key | Default | Meaning |
|---|---|---|
| `times` | `07:30, 18:00` | 24-hour local times, comma separated, up to 6. Empty means on demand only. Takes effect without a reload. |
| `adapters` | `auto` | `auto` adds sections for supported plugins that are installed; `off` keeps to core bb. |
| `lookbackHours` | `24` | How far back finished threads and hot spells count. |

## Limits

- A slot missed while bb was not running is written on the next minute after bb starts, until the next slot takes its place.
- Each source gets 8 seconds (account usage 20); a slow or changed plugin shows as unavailable without holding up the rest.
- `bb plugin logs briefing` shows which source could not be read and why.
