# Charcha

Test an app flow on a simulated Indian audience before real people see it.

Give Charcha 4 to 8 screenshots and a goal. Claude creates a panel of people, each with their own personality and history with your industry. They go through the flow one screen at a time, debate where they disagree, and you get a report on what to fix and what to ask real users.

> **This is not a survey.** Every reaction is imagined by an AI model. Use it to find things worth checking, not to predict what real people will do.

**Status: early and unproven.** There is a command-line tool but no web app yet. We have not yet shown that it beats asking an AI model once. The [check](#does-it-work) below is how we will find out.

In a first 12-person trial on the invented example app, Charcha and one plain prompt named the same worst screen. The panel gave more detail on why people would stop, but its members sounded too alike and too many of them stopped. That trial also exposed a debate bug, since fixed.

## Try it

You need Node 22 or later.

```bash
git clone https://github.com/Arunachalamkalimuthu/charcha.git
cd charcha
npm install
npm run charcha -- run examples/demo-wallet/flow.json --fake
```

`--fake` uses canned answers, so it needs no key and costs nothing. For a real run, set `ANTHROPIC_API_KEY` to a [Claude API key](https://platform.claude.com/) and drop `--fake`:

```bash
npm run charcha -- run examples/demo-wallet/flow.json --estimate   # rough cost only
npm run charcha -- run examples/demo-wallet/flow.json --budget 5
```

The run stops before it passes the spending limit, and finished work is kept. Repeat the command with the same `--out` folder to continue.

## Test your own flow

Copy `examples/demo-wallet`, replace the screenshots and edit `flow.json`:

```json
{
  "title": "My app sign-up",
  "industry": "health insurance",
  "goal": "Buy a policy for my parents",
  "screens": [{ "image": "1.png" }, { "image": "2.png", "note": "price page" }, { "image": "3.png" }, { "image": "4.png" }],
  "audience": { "minAge": 25, "maxAge": 50, "zones": ["Urban"], "states": ["Kerala", "Tamil Nadu"] },
  "panel": 20
}
```

You can filter by `minAge`, `maxAge`, `sex`, `states`, `zones`, `education`, `occupations` and `languages`. `npm run charcha -- audience` lists the values.

With no filters, the panel mirrors adults in the dataset. That means mostly rural, with many people who cannot read, so most app flows need a narrower audience.

**Screenshots are sent to the Claude API.** Remove personal data first, and only use screens you have the right to share. Everything else stays on your machine.

## How it works

1. **Pick people.** Age, place, education and job are sampled from 10,000 synthetic Indian adults.
2. **Create personalities.** Claude invents each person's habits, attitude to money, trust and past with your industry. It does not see your screens at this point.
3. **Walk the flow.** Each person is a separate Claude agent that sees one screen at a time and never a later one.
4. **Debate.** People who reached a disputed screen take sides, discuss it, then vote again.
5. **Report.** Counts come from code, not from the model. Findings that cite comments that do not exist are dropped.

## Compare with real numbers

Put real drop-off in a file such as [`real.json`](examples/demo-wallet/real.json) (the numbers there are invented), then run:

```bash
npm run charcha -- compare runs/<folder> real.json
```

The personas never see these numbers.

## Does it work?

The check runs Charcha against one plain prompt on flows whose real drop-off is known. Each flow gets its own folder with `flow.json`, its screenshots, `real.json` and `check.json`:

```json
{ "mostInformationScreen": 3 }
```

That is the screen asking for the most information, chosen by a person before seeing any results.

```bash
npm run charcha -- check run flows --out runs/check
# someone who knows the flows fills in ratings.csv
npm run charcha -- check score runs/check
```

To pass, over at least 5 flows, Charcha must name the worst screen in 60% of them, do so more often than both the plain prompt and always picking the screen that asks for the most information, and have a higher share of findings rated useful. A tie is a fail. Results will be published either way.

## Known limits

- All personas come from one model, so they share its blind spots. A hundred of them are not a hundred independent opinions.
- AI personas tend to be more alike and more agreeable than real people, and are likely weakest for groups with little presence online.
- Personalities and industry histories are invented, not data. There is no income or spending data yet.
- Screenshots cannot show slow loading, fiddly controls or real-life distractions.

Do not use it to decide who gets credit, care, work or benefits, or in place of talking to the people affected.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The most useful contribution is a flow with known drop-off that you have the right to share.

## Licence

Code: [MIT](LICENSE). Persona data: CC BY 4.0, from NVIDIA Nemotron-Personas-India. See [data/README.md](data/README.md).
