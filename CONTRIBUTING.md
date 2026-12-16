# Contributing

```bash
npm install
npm run typecheck
npm test
```

Tests use canned answers and need no API key. `test/ui.test.ts` clicks through the page in Google Chrome, and is skipped if Chrome is not installed.

**Please keep these rules:**

- Personas never see a later screen, and real drop-off data never enters a prompt.
- Counts come from code, never from a model.
- A failed call is "no answer", never a stop.
- Every report says it is a simulated audience.
- Do not change the pass mark of the check after seeing results.

**Adding a test flow:** only share screenshots and numbers you have the right to publish, with personal data removed.

## The website

The pages are in `site/`. `npm run build:site` turns them into plain files in `site-dist/`. `npm run deploy:site` builds them and replaces the `gh-pages` branch, which GitHub Pages serves. To add a blog post, copy one in `site/pages/blog/` and change the title, description and date on its first line.
