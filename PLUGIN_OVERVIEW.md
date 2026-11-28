Know what needs you before you ask. Briefing writes a short digest of your bb every morning and evening: threads waiting for you or failed, pull requests to act on, how much account headroom is left, and automations that failed.

## What you get

- A **Briefing** page in the sidebar with a badge that counts what needs you. Rows open their thread or pull request.
- A morning and an evening briefing, at times you choose, plus a Refresh button.
- An Iris card and a live Iris feed (`plugin:briefing/latest`), so an agent can answer "status?" with the real numbers.
- A `bb briefing` command for terminals and agents.

## Works with what you have

Core sections read bb itself: threads, the GitHub PR Status plugin, Account Pooler (or bb's own provider limits) and Automations. When Collective, Heatseeker, vstack or Argus are installed, each adds one line (Admiral is included only when it opens plugin RPC). Missing plugins are left out quietly, and a plugin that cannot be read shows as unavailable without holding up the rest.

## How it works

Everything stays on your machine. Briefing only reads, never acts, needs no account or API key, and calls no model.
