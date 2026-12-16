# Engine and Check Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox syntax.

**Goal:** A command-line engine that runs a simulated panel through an app flow, and a check that shows whether it beats one plain prompt.

**Architecture:** Small modules under `src/`. Every model call goes through `Llm.call`, which handles caching, the spending limit, the journal and failures. Tests replace only the transport beneath it, so they need no API key.

**Tech Stack:** Node 22, TypeScript, `@anthropic-ai/sdk`, zod, sharp, vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-charcha-design.md`

## Global Constraints

- 4 to 8 screens; panel default 20, maximum 100; adults only.
- Default model `claude-opus-5-5`, effort `low`; also `claude-sonnet-5-5`, `claude-haiku-5-5`.
- Personas never see later screens. Real drop-off data never enters a prompt.
- Counts come from code. Failed calls are "no answer", never a stop.
- Every report carries "SIMULATED AUDIENCE - not survey data".
- No server-side model fallback: a panel mixing models would spoil the check.

## Review Focus

1. Bad key or no credits: stop at once with a clear message, not a panel of "no answer".
2. Spending limit hit mid-run: keep finished work, mark the report partial, allow resuming with a higher limit.
3. Misspelt audience value: error listing valid values, not an empty panel.
4. Crash while writing the journal: the damaged last line is ignored on resume.
5. Same output folder reused for a different test: refuse, never mix runs.

## Tasks

Each task: write the tests named, see them fail, implement, see them pass, commit.

- [x] **1. Personas** - `src/random.ts`, `src/personas.ts`, `scripts/build-personas.ts`.
  `samplePanel(all, audience, size, seed): Persona[]`. Tests: same seed gives same people; no repeats; filters apply; too few matches and unknown values throw.
- [x] **2. Model calls** - `src/budget.ts`, `src/journal.ts`, `src/llm.ts`.
  `Llm.call({id, shared, personal, schema, maxTokens}): Promise<{ok:true,data}|{ok:false,reason}>`. Tests: reservation blocks overspend; replay makes no new call; damaged last line ignored; refusal and truncation are not ok; authentication error throws; five errors in a row throw.
- [x] **3. Spawn and walk** - `src/flow.ts`, `src/prompts.ts`, `src/spawn.ts`, `src/walk.ts`.
  `spawnPeople(flow, panel, llm): Promise<Person[]>`. Tests: spawn requests contain no images; a missing person is asked for once more, then it throws.
  Tests: no request for screen N contains a later image; first call per screen finishes before others start; a stopped persona is not asked again; no answer is not a stop.
- [x] **4. Debate** - `src/debate.ts`.
  Tests: only personas who reached the screen take part; fewer than 6 eligible or no A/B split means no debate; changed counts use people who answered both times.
- [x] **5. Report and compare** - `src/report.ts`, `src/compare.ts`, `src/run.ts`.
  Tests: counts match steps; findings with unknown or no comment IDs are dropped; label always present; budget stop gives a partial report; loss uses share of those who reached.
- [x] **6. Check** - `src/check.ts`.
  Tests: pass needs 60% of at least 5 flows, strictly more than both alternatives, and a higher useful share; ties fail; unrated rows are an error; ratings file does not reveal the source.
- [x] **7. Command line, example, project files** - `src/cli.ts`, `src/fake.ts`, `examples/`, README, LICENSE, CONTRIBUTING, CI.
  Verify: a full `--fake` run from a fresh clone.
