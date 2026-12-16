# Charcha: design

Working name ("charcha" is Hindi for discussion). Status: approved 2026-12-16; engine and check in progress.
Items marked **[call]** are open to change.

## Intent

Teams ship sign-up flows, posts and ideas on gut feeling, because real research is slow and expensive. Charcha puts a flow in front of a simulated, demographically varied Indian audience, lets them disagree, and reports what to fix and what to ask real people.

It finds problems worth checking. It does not measure what India thinks.

## Goals (version 1)

1. A non-coder uploads 4 to 8 screenshots, sets a goal ("sign up and make a first payment"), picks an audience and gets a useful report.
2. Every finding traces back to the screen and the persona comments behind it.
3. The user can compare a run with real drop-off data and see how well it matched.
4. It runs on the user's own machine with their own Claude API key. Someone comfortable with a terminal does the one-time setup; after that, no coding is needed. An installer is a later step. **[call]**

## Non-goals (version 1)

- Posts, ads, prices and startup ideas. These come next on the same engine.
- Clicking through live apps; Figma import.
- Hosted service, accounts, teams, payments.
- Audiences outside India; interface languages other than English.
- AI providers other than Claude and OpenAI. Both were added on 2026-12-16 at the user's request: Claude Code login, Claude API key, Codex login and OpenAI API key.

## Anti-goals

- Presenting simulated counts as survey results or forecasts.
- Personas that are caricatures of a state, religion, caste or class.
- Feedback no better than one good prompt. If the check below shows this, stop and rethink.

## Approaches considered

1. **Web app on our own small engine (chosen).** Reaches non-coders and gives full control of the flow and debate. More to build.
2. Add-on to Microsoft TinyTroupe. Fastest start, but mostly reaches Python users and ties us to its design.
3. Command line and library only. Small, but product managers and researchers are unlikely to use it.

## What the user sees

1. **New test:** upload and order screenshots, optional note per screen, goal, audience filters, panel size, model. Shows an estimated cost and a spending limit before starting.
2. **Live run:** progress per screen, then the debate as it happens. Can be stopped; finished work is kept.
3. **Report:**

```
SIMULATED AUDIENCE - not survey data        20 personas, India 18-40

Screen            Continued   Main reason for stopping
1 Phone number      20
2 OTP               19        no waiting time shown
3 ID upload         12        "why do you need this?"

Fix first    Explain why ID is needed              [8 comments]
Debate       ID before or after showing value?     5 of 19 changed position
Ask real people   "What would make you comfortable uploading ID?"
```

4. **Compare with real data:** the user enters how many real people reached each screen and how many finished. The page shows real and simulated loss per screen side by side, and whether both name the same worst screen. There is no overall accuracy score. This data is never sent to any persona or to the report writer.

## How a run works

**1. Pick the panel.** Random sample from personas matching the filters, using a saved seed so a run can be repeated with the same people. With no filters, the mix follows the dataset. The report shows the panel's actual make-up. If too few personas match, say so; never repeat a persona.

**2. Spawn the people.** For each person picked, Claude creates a personality when the run starts: phone habits, attitude to money, what earns or loses their trust, their own history with the industry being tested, and their situation that day. The user names the industry for each test, so the same facts give a different person for insurance than for shopping. Claude sees the demographic facts, the goal and the industry, never the screens, so nobody is designed to fail at a given step. People are created in groups of 10 so they differ from one another. The report says personalities are invented and lists them.

**3. Walk the flow.** Each persona is its own Claude agent and remembers only its own earlier screens. Each persona sees one screen at a time and never sees later screens. For each screen it returns: what it thinks the screen is asking, continue or stop, the reason, anything confusing, anything worrying, and confidence. A persona that stops gives its reason and leaves the walk. It can still debate screens it reached.

**4. Debate.** One model call picks up to 3 points of real disagreement from the walk. For each, 6 personas with differing views speak for 2 rounds, seeing what was said before. Each point is tied to a screen, and only personas who reached that screen may speak or vote on it. **[call]** Those personas state a position before seeing the debate and again after reading it. The report gives the number eligible, such as "5 of 12 changed position". A point with fewer than 6 eligible personas is not debated. If there is no real disagreement, the report says so and the debate is skipped.

**5. Report.** Counts are computed in code, never by a model. One model call groups comments into findings, and each finding must cite comment IDs. Findings citing missing IDs are dropped.

## Personas

Source: NVIDIA Nemotron-Personas-India, CC BY 4.0, `en_IN` split (1 million synthetic personas). Attribution goes in the README and the app.

- The full download is about 9.6 GB, so the repo ships a random extract of 10,000 rows plus the script that made it. **[call]**
- Filters use fields confirmed on the dataset card: age, sex, state, urban/rural (`zone`), education level, occupation, first language.
- Only demographic facts are taken from the dataset: those fields, marital status and district. Its written profiles are left out, because names and cultural background can signal caste or religion, and personalities are created fresh for each run.
- **Gaps:** there is no income or spending field, and nothing on smartphone use. Version 1 has no figures for these, and the audience screen says so. A spawned personality includes an attitude to money, which is invented, not data. An unfiltered panel mirrors adults in the dataset, so it is mostly rural and includes many people who cannot read. Most app flows need a narrower audience. Adding spending power from government household-spending data is the first planned follow-up.
- The panel is adults only (18+). **[call]**

## Any country, any industry (added 2026-12-16)

The user asked for more than India, for the researcher to say what they want and have it done, and for a form that changes with the industry.

- **Countries.** Twelve have sampled population data. For any other, the AI invents the basic facts too, and the page and report say so.
- **Say what you want.** One AI call turns a sentence into a filled-in form. Nothing runs until the researcher has checked it and pressed start.
- **Industry questions.** The AI suggests questions with answers; the researcher edits them. Code spreads people evenly over the ticked answers. They are for comparing reasons, not for estimating shares.

## Claude usage

- Default model `claude-opus-5-5` at low effort, with Sonnet 5.5 and Haiku 5.5 selectable. Structured outputs for every step.
- Shared material (instructions, goal, screens so far) comes first in each request and the persona last, so the panel shares one prompt cache. The first call for each screen finishes before the rest start.
- Images are resized before sending.
- Refusals, truncated replies and errors are recorded as "no answer", shown in the report and never counted as a stop.
- **Rough cost, to be replaced by measurement:** with 6 screens on Opus 5.5, about $10 for 100 personas and $2 to $3 for 20. Sonnet is roughly half; Haiku is far cheaper but its quality here is untested. Default panel is 20, maximum 100. **[call]**
- The spending limit is checked before each call, counting calls in progress.

## Does it work? The check **[call]**

**This comes before the web app.** Build order: engine, then a simple script to run it, then this check, then the web app only if the check passes. (Changed on 2026-12-16: the user asked for the local research page before the check.)

It needs at least 5 flows with known drop-off that we have the right to use. Finding them is an open task. Until they exist, work stops after the engine and script.

"Worst screen" means the screen losing the highest share of the people who reached it. For each flow, using the same model and screenshots, compare:

- **Worst screen:** Charcha's pick, one plain prompt's pick, and the screen asking for the most information (chosen by a person before seeing any results).
- **Usefulness:** someone who knows the flow rates findings from Charcha and from the plain prompt as useful or not, without knowing which is which.

**Pass:** Charcha names the worst screen in at least 3 of 5 flows, more often than either alternative, and has a higher share of useful findings than the plain prompt. A tie is a fail. The bar is fixed before any run. After a fail, decide whether to change the approach or stop. Publish the results either way. Five flows is an early signal, not proof.

## Technology **[call]**

- The engine keeps each run in plain files (one line per finished call), which is enough to resume. SQLite arrives with the web app, if it is needed.
- TypeScript, Next.js, SQLite, the official Anthropic SDK; one process, started with one command on Node 22.
- Engine in its own folder with no web code, so a command-line version is possible later.
- Runs survive a page refresh. After a restart, an interrupted run can be resumed without repeating finished calls.
- Tests use recorded or fake model replies, so contributors need no API key.

## Privacy and safety

- Screenshots and results stay on the user's machine, except what is sent to the Claude API. The upload screen says this and asks users to remove personal data.
- The API key is read from the environment on the server and never reaches the browser or the database.
- The server listens on localhost only by default, as there is no login.
- Text inside screenshots is treated as content to react to, not as instructions.
- Every report and export carries the "simulated audience" label.

## Open source **[call]**

- MIT licence for the code; persona data stays CC BY 4.0 with attribution.
- Example flow uses invented screens, with no third-party material.
- Choose a final name before publishing; "charcha" is already taken on npm.

## Left to the builder

Screen layout and styling, database tables, exact prompts, image size, number of parallel calls, retry settings, libraries.
