# Briefing

A bb plugin: a digest of what needs the person, written on a schedule and on demand. `server.ts` wires settings, the minute tick, RPC, the Iris feed (`/iris/latest`) and the CLI. `src/collectors.ts` holds the core sources, `src/adapters.ts` the optional plugins, `src/digest.ts` runs them, `src/card.ts` renders Iris, `app.tsx` is the sidebar page.

## Rules that are easy to break

- Generic and public: no personal names, studio names, hostnames or emails in code, fixtures or docs. Account addresses are masked (`maskAccount`).
- Read only. A collector never writes, answers, merges or retries.
- Every adapter checks that its plugin is running, parses with loose schemas, and fails into one `unavailable` section. Add a fallback test for each new adapter.
- No agent tools: the CLI and the Iris feed cover agents, and agent tool schemas count against other providers' MCP caps.
- Colors come from bb's tokens (`--attention`, `--warning-text`, `--destructive-text`, `--success`). No gradients or custom palettes.
- Copy is US English, with no em dashes and no exclamation marks.

## vstack
- Landing: none yet (new repo, not pushed)
- Platforms: bb-plugin
- Verify: `npm run typecheck`, `npm test`, `bb plugin build .` (zero warnings), `bb iris check` on `bb briefing card` output; screenshots on a dev bb instance, never the owner's real bb.
