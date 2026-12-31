# Putting it online

You need two repositories on GitHub: `remasters` (this one) and `remasters-packs`.

## 1. Push both

Create two empty public repositories, then in each folder:

```
git init -b main
git add .
git commit -m "First version"
git remote add origin https://github.com/natureglass/remasters.git
git push -u origin main
```

Use `remasters-packs.git` for the second.

## 2. The site

1. In `remasters`, open Settings, Pages. Source: **Deploy from a branch**, branch **main**, folder **/ (root)**.
2. At your domain provider, add a DNS record for `amidar.dev`: type **CNAME**, name **remasters**, target **natureglass.github.io.** (with the dot).
3. Back in Settings, Pages, the custom domain should read `remasters.amidar.dev`. When the check passes, turn on **Enforce HTTPS**. The site needs HTTPS to work.

## 3. The packs

In `remasters-packs`:

1. Settings, General, Features: turn on **Discussions**. Optional: add a category called **Remasters**. Otherwise votes go under General.
2. Settings, Actions, General, Workflow permissions: **Read and write permissions**.
3. Settings, Pages, Source: **GitHub Actions**.
4. Actions, **Publish list and votes**, Run workflow.

It then runs after every change and every six hours. GitHub pauses timed jobs in public repositories after 60 days without activity; running it once by hand starts it again.

Until this repository is online the site uses the copy of the demo remaster in `demo/packs`.

## The picture in the list

The front page shows a picture of every remaster. It is `preview.webp` (or `preview.png`) in the folder of the remaster, next to `pack.json`. The Studio puts one in every remaster that it saves: **Take a picture now** under Finish, or else what is on the screen at that moment. To use another one, replace the file. The site shows it in a frame of 16 to 10, and 960 pixels wide is enough. `scripts/index.mjs` puts it in the list by itself.

## The page of a remaster

Every remaster in the list has a page on the site, such as `remasters.amidar.dev/#remaster/xenon2/xenon2-hd`. It shows the `README.md` in the folder of that remaster, with its pictures, tables and links, and a button to open the game. Without a README it shows the `about` line. Nothing has to be set up for it: a README that is added or changed shows up as soon as GitHub has published it. Pictures go in the same folder and are linked the usual way, for example `![Stage 1](img/readme/stage-1.webp)`. HTML in a README is limited to what GitHub allows as well; scripts, styles and frames are left out (`app/readme.js`).

## Updates

Browsers keep files for a while. So that nobody gets a mix of old and new ones, the site compares `files.json` with the last visit and fetches what changed. GitHub needs a minute or two to publish everything. Who visits in between sees a short message, and the site starts as soon as the files are there. After you change something in `app`, `vendor`, `index.html` or `style.css` yourself, run `npm run files` before you push. `npm test` tells you when you forgot.

## Moving things

Addresses are in `app/config.js`. If the packs outgrow GitHub Pages, change the first entry of `packIndexes`.
