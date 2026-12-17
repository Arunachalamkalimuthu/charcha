# Charcha

Test an app flow on simulated people, from any country and in any industry, before real people see it.

Give Charcha 4 to 8 screenshots and a goal. An AI model creates a panel of people, each with their own personality and history with your industry. They go through the flow one screen at a time, debate where they disagree, and you get a report on what to fix and what to ask real users.

**[Website](https://arunachalamkalimuthu.github.io/charcha/)**, with a recorded study, use cases and a blog.

> **This is not a survey.** Every reaction is imagined by an AI model. Use it to find things worth checking, not to predict what real people will do.

**Status: early and unproven.** We have not yet shown that it beats asking an AI model once. The [check](#does-it-work) below is how we will find out.

In a first 12-person trial on the invented example app, Charcha and one plain prompt named the same worst screen. The panel gave more detail on why people would stop, but its members sounded too alike and too many of them stopped. That trial also exposed a debate bug, since fixed. In a later 8-person trial with GPT-6.2 Sol, all 8 stopped at that same screen, so nobody saw the last two.

## Try it

You need Node 22 or later.

```bash
git clone https://github.com/Arunachalamkalimuthu/charcha.git
cd charcha
npm install
npm run ui
```

Open http://localhost:4317 and say what you want to find out, such as "why do people in Brazil give up when they buy pet insurance in our app?". The AI fills in the form: industry, country, goal, ages and the questions that matter in that industry. Change anything you like, add your screenshots and start. The page runs only on your computer. For a free look, choose **Use the example app** under Screens and **Demo answers** under Who answers. The answers are canned.

## Choose who answers

| In the page | `--use` | What you need | Who pays |
|---|---|---|---|
| Claude Code login | `claude-code` | Claude Code, signed in | Your Claude plan's allowance |
| Claude API key | `claude-api` | `ANTHROPIC_API_KEY` | Your Claude API account |
| Codex login (ChatGPT) | `codex` | Codex, after `codex login` | Your ChatGPT plan's Codex allowance |
| OpenAI API key | `openai-api` | `OPENAI_API_KEY` | Your OpenAI API account |

Set keys in your terminal before starting Charcha. The page never asks for them. A ChatGPT plan does not include OpenAI API use.

The two logins are for your own use on your own computer. They use more tokens per person than a key, because the screens are sent again for each call. Costs shown for them are what the same work would cost at API prices.

Both logins have been tried with real runs. The two API key options are only covered by tests with made-up replies so far.

## Use the command line

```bash
npm run charcha -- run examples/demo-wallet/flow.json --estimate   # rough cost only
npm run charcha -- run examples/demo-wallet/flow.json --fake       # canned answers, free
npm run charcha -- run examples/demo-wallet/flow.json --use codex --budget 5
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
  "country": "India",
  "who": "People whose parents have no cover",
  "audience": { "minAge": 25, "maxAge": 50, "zones": ["Urban"], "states": ["Kerala", "Tamil Nadu"] },
  "questions": [{ "question": "Do they already have a policy?", "answers": ["Yes", "No, never", "They let it lapse"] }],
  "panel": 20
}
```

You can filter by `minAge`, `maxAge`, `sex`, `states`, `zones`, `education`, `occupations` and `languages`. `npm run charcha -- audience japan` lists the values for a country. `states` means that country's main regions, and not every country has `zones` or `languages`.

`questions` are the things that matter in your industry. People are spread evenly over the answers, so the groups are not real shares. The report shows who stopped in each group.

## Figma, Claude Code and Codex

All three use the Charcha app running on your computer, so start it first with `npm run ui`. The **Connect** page in the app shows the same steps with the right paths filled in.

**Figma.** In the desktop app, choose Plugins, Development, Import plugin from manifest, and pick `integrations/figma/manifest.json`. Select 4 to 8 screens, run the plugin and paste the code from the Connect page. The screens open in a new study.

**Claude Code.** From the Charcha folder:

```bash
claude plugin marketplace add "$PWD"
claude plugin install charcha@charcha
```

**Codex.** From the Charcha folder:

```bash
codex plugin marketplace add "$PWD"
codex plugin add charcha@charcha
```

Then ask for what you want: "Test these five screens with Charcha on first-time users". The plugin tells the assistant to show you the cost and wait for your yes before a study starts. Screens are sent to the AI you choose to answer.

## Countries

There is population data for Belgium, Brazil, El Salvador, France, Germany, India, Japan, Singapore, South Korea, the United Kingdom, the United States and Vietnam.

Any other country works too, but the AI then invents the age, place and job of each person as well, so the mix will not match the real country. The page and the report say so. Describe the people you want in `who`; the only filters are ages.

Everyone answers in English, whatever their language.

With no filters, the panel mirrors adults in the dataset. In India that means mostly rural, with many people who cannot read, so most app flows need a narrower audience.

**Screenshots are sent to the AI you choose**, Anthropic's or OpenAI's. Remove personal data first, and only use screens you have the right to share. Everything else stays on your machine.

## How it works

1. **Pick people.** Age, place, education and job are sampled from synthetic adults that follow the country's statistics: 10,000 for India and 3,000 for each other country. Your industry questions are then shared out among them.
2. **Create personalities.** The AI invents each person's habits, attitude to money, trust and past with your industry. It does not see your screens at this point.
3. **Walk the flow.** Each person is a separate AI agent that sees one screen at a time and never a later one. They say what they would press. A separate check, which does see the next screen, decides if that press leads there. After one wrong press they try again; after two they count as lost.
4. **Debate.** People who reached a disputed screen take sides, discuss it, then vote again.
5. **Report.** Counts come from code, not from the model. Findings that cite comments that do not exist are dropped.

## Compare with real numbers

In a finished study, open **Compare with real people**. Charcha can read a funnel from Mixpanel, Amplitude, PostHog or Google Analytics once its keys are in a file named `.env` (the **Connect** page in the app lists them). You can also paste the funnel table from any tool, or add the CSV file you downloaded. A table works if the table has one row per step with the number of people who reached it. You can also type the numbers, or put them in a file such as [`real.json`](examples/demo-wallet/real.json) (the numbers there are invented), then run:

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

Code: [MIT](LICENSE). Persona data: CC BY 4.0, from NVIDIA Nemotron-Personas. See [data/README.md](data/README.md).
