---
name: test-a-flow
description: Test an app flow on simulated people with Charcha and see where they give up or get lost. Use when the user wants feedback on screens, a user flow, a sign-up, a checkout or a redesign before launch, asks where users will drop off, or wants to compare a simulated study with real funnel numbers.
---

# Test a flow with Charcha

Charcha shows 4 to 8 screens, one at a time, to AI-made people. Each says what they would tap. It finds problems worth checking; it does not predict real numbers.

## Before starting
1. Call `charcha_status`. If Charcha is not running, ask the user to run `npm run ui` in the Charcha folder, or offer to do it.
2. Get the screens as image files, in order. If the user has a Figma file and Figma tools are available, export each screen as a PNG at least 750 pixels wide. Look at every image yourself first.
3. Check the screens for:
   - personal data: ask the user to remove it
   - small or blurry text: ask for sharper images, or people will complain about the picture instead of the design
   - sample numbers that contradict each other: add a short note such as "the prices are sample numbers"
4. Write the goal from the person's side. Never name the right button in the goal or in a note, because that gives the answer away.

## Starting
1. Call `estimate_study`. 8 people are enough for a first look.
2. Tell the user the rough cost, who answers, and that the screens are sent to that AI. Start only after they agree to the cost limit. `demo` is free, but its answers mean nothing.
3. Call `start_study`, give the user the link, then call `get_study` with `wait_seconds` until the state is `done`.

## Reporting
- Open with where people got off and why: "6 of 8 got lost on screen 2. They looked for a way to skip the ID check and found none."
- Keep "gave up" and "got lost" apart. Getting lost means the screen hid the way on.
- Use the counts from `screens`. Do not count from the written comments.
- Say the people are simulated, and pass on the questions in `ask_real_people`.
- If most people left early, say that the later screens were barely tested.
- Ignore complaints caused by sample data or image quality, and say that you did.

## Comparing with real people
Numbers read with `read_funnel` become part of this conversation, so ask before reading company data. Then use it to get the real numbers. Match each step to a screen with the user before calling `compare_with_real`. One match is not proof that the simulation works.
