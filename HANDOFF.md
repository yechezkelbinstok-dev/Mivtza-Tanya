# Handoff notes

For whoever works on this next, a person or an AI. Written December 30, 2026. The README has the setup steps; this has the rest.

This repo is public. No names of bochurim, marks, passwords or email addresses in it, in these notes either.

## What there is

- **The website:** https://yechezkelbinstok-dev.github.io/Mivtza-Tanya/ (GitHub Pages, from `main`). Plain HTML, CSS and JavaScript, with nothing to build. A push to `main` goes live in a minute or two.
- **The Google Sheet** has all the information. It is in the owner's Google Drive and is private. Its tabs are made by the script; don't rename them or move columns.
- **The script in the Sheet** is a copy of `google/Code.gs`. A push here does **not** change it: it has to be pasted into Apps Script and deployed (README, "Changing the script later"). Use Manage deployments > Edit > New version, so that the address in `config.js` stays the same.
- **The admin password** is kept in the script, scrambled. To change it, use the Sheet's menu: Mivtza Tanya > Set admin password. That signs every device out.

## How it works

- `compute()` in `google/Code.gs` works out every credit, for the Sheet and for the website. There are no spreadsheet formulas.
- 10 tests, 20 Shiurim, two Shiurim to a test.
- Final mark: the original mark, plus or minus the manual adjustment, plus 5 for each Shiur of that test, up to 100.
- Test credits: 7 for 80-89, 8.5 for 90-99, 10 for 100, and 1 more for each test completed before it. Under 80 earns nothing but counts as completed. A missed test doesn't.
- Shiurim credits: 0.85 for the first, and 0.2 more for each one after it. All 20 earn 55.
- Everybody picks his name to see his page. Only the administrator signs in, and a device stays signed in until signing out.
- The website keeps a copy on the device (`tanya-copy` in localStorage), so pages open at once and then check for newer marks. Saving happens in the background; changes that haven't been saved are kept on the device (`tanya-unsaved`).
- The script also keeps a copy of the Sheet (`keepCopy`, `readCopy`), because opening the Sheet takes Google a few seconds.

## What the owner decided

- It is called **Mivtza Tanya**, and it is **bochurim**, not bachurim.
- The rules came from a first draft and may still change. The people running the mivtza decide them.
- The first test was different. The other tests have 10 questions.
- No late system. It was built, made simpler, and then taken out. A late test is handled with the manual adjustment.
- No projected totals, and no personal codes for the bochurim.
- To give somebody a certain final mark, use the manual adjustment on his test.
- The clock on the Sheet is New York time.
- No pop-ups or alerts. Short, plain words. Nothing that looks made by AI: a big redesign was tried and undone (7425b70), so keep the look that is there now.
- Pushing straight to `main` is fine.
- Explain things simply, one step at a time. It is often read on a phone.

## Still open

- The last change to `google/Code.gs` (867cc4d, December 29) makes the site open faster. It isn't known whether it was pasted into Apps Script. If the site is slow the first time it opens on a device, paste it in and deploy a new version. The website works with either version.
- A "Seder Dvar Malchus" on Mondays and Thursdays was mentioned once and never explained. Nothing was built.

## Tests

`node --test tests/*.test.js`. They use a stand-in for Google (`tests/fake-google.js`) and Playwright for the website.

## Also in this repo

- `signs/`: the Yud Shvat mivtza sign, 18 x 24 inches. Print the PDF. To change the words, edit the HTML file, open it in Chrome and print it to PDF.
- `chazan/sw.js`: the davening clock was here by mistake for a day. This file only clears the old copy from devices that opened it, and can be deleted after a few months. The clock is now in the `shluchim` repo, in `davening/`, with its own notes there in `HANDOFF.md`.
