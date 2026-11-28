# Briefing for bb

A morning and evening digest of what needs you across bb.

- **Threads** waiting for you, failed, or finished and unread
- **Pull requests** to act on: failing checks, changes requested, conflicts, ready to merge
- **Accounts**: the tightest usage window across Account Pooler accounts, or bb's own provider limits
- **Automations** that failed or cannot run
- **Optional**: Collective, Heatseeker, vstack and Argus add one line each when installed (Admiral is included only when it opens plugin RPC)

It shows as a **Briefing** page in the sidebar (with a badge), an Iris card, a live Iris feed and a `bb briefing` command. It only reads and calls no model.

## Install

```sh
bb plugin install git:https://github.com/<owner>/bb-plugin-briefing.git
```

## Use

```sh
bb briefing              # the latest briefing
bb briefing refresh      # write one now
bb briefing card         # an Iris block to paste into a reply
bb briefing card --live  # an Iris block that stays current
```

In any Iris card: `load("plugin:briefing/latest")`.

## Settings

| Setting | Default | |
|---|---|---|
| Briefing times (`times`) | `07:30, 18:00` | 24-hour local times; empty for on demand only |
| Other plugins (`adapters`) | Include when installed | Or core bb only |
| Look back (`lookbackHours`) | 24 | How far back finished threads and hot spells count |

## Develop

```sh
npm install
npm run typecheck
npm test
bb plugin build .
```

## License

MIT

Icons are from [Lucide](https://lucide.dev) (ISC, see `icons/LICENSE-lucide`).
