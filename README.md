# Mivtza Tanya

A website and Google Sheet for running the mivtza: tests, Shiurim, credits and the leaderboard.

- **Google Sheet:** keeps all the information, privately.
- **Script in the Sheet** (`google/Code.gs`): does every calculation and checks the password.
- **Website** (this repo, through GitHub Pages): everybody picks his name to see his credits. The administrator signs in to enter marks and Shiurim.

This repo is public. Never put names, marks or passwords in it.

## Setting it up (once, on a computer)

1. Open the Google Sheet. Under **File > Settings**, check that the time zone is right.
2. Choose **Extensions > Apps Script**. Delete what is there, paste in all of [`google/Code.gs`](google/Code.gs), and save.
3. At the top, pick **setup** and press **Run**. Google asks for permission. Because this is your own private script, it may say the app isn't verified: choose **Advanced**, then **Go to (project name)**.
4. Go back to the Sheet and reload it. Choose **Mivtza Tanya > Set admin password**.
5. In Apps Script, choose **Deploy > New deployment**, type **Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Deploy, and copy the web app URL ending in `/exec`.
6. Put that URL in `config.js`. After it reaches the `main` branch, the site connects within a couple of minutes.

"Anyone" lets the website reach the script. Anybody with the website link can open any bochur's page. Entering or changing anything needs the admin password.

## Adding or removing a bochur

In the Sheet's **Bochurim** tab, type his name in the next empty row, or untick **Active**. The rest fills in by itself.

## Changing the script later

Paste in the new `Code.gs` and save. Then use **Deploy > Manage deployments > Edit > Version: New version > Deploy**. This keeps the same URL.

## Chazan clock

`chazan/` is a separate page, at `/chazan/`: a timer for each part of weekday Shacharis, for a minyan or for a yachid. Six quick taps on Home open it. It has nothing to do with the mivtza or the Sheet. Times that somebody changes stay on that person's device. The parts, their starting times and where the times come from are at the `PARTS` list in `chazan/index.html`.

## Tests

```bash
node --test tests/*.test.js
```

The website and chazan clock tests need Playwright. The tests use a stand-in for Google Sheets, not Google itself.
