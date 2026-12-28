# Mivtza Tanya

A website and Google Sheet for running the mivtza: tests, Shiurim, credits and the leaderboard.

- **Google Sheet:** keeps all the information, privately.
- **Script in the Sheet** (`google/Code.gs`): does every calculation and checks the password.
- **Website** (this repo, through GitHub Pages): where marks and Shiurim are entered and credits are seen.

This repo is public. Never put names, marks, passwords or personal codes in it.

## Setting it up (once, on a computer)

1. Open the Google Sheet. Under **File > Settings**, check that the time zone is right.
2. Choose **Extensions > Apps Script**. Delete what is there, paste in all of [`google/Code.gs`](google/Code.gs), and save.
3. At the top, pick **setup** and press **Run**. Google asks for permission. Because this is your own private script, it may say the app isn't verified: choose **Advanced**, then **Go to (project name)**.
4. Go back to the Sheet and reload it. Choose **Mivtza Tanya > Set admin password**.
5. In Apps Script, choose **Deploy > New deployment**, type **Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Deploy, and copy the web app URL ending in `/exec`.
6. Put that URL in `config.js`. After it reaches the `main` branch, the site connects within a couple of minutes.

"Anyone" lets the website reach the script. The script gives out nothing without the admin password or a bochur's personal code.

## Changing the script later

Paste in the new `Code.gs` and save. Then use **Deploy > Manage deployments > Edit > Version: New version > Deploy**. This keeps the same URL.

## Tests

```bash
node --test tests/*.test.js
```

The website test needs Playwright. The tests use a stand-in for Google Sheets, not Google itself.
