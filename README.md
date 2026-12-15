# Practice Tests

A small static website for short multiple-choice practice tests, made for an iPad.
Each test draws 10 questions from a larger question bank (easy / medium / hard mix),
gives instant feedback with an explanation after every answer, and keeps a history of
scores and weak topics in the browser.

First test: **Science 7 – Plants for Food and Fibre**.

- Plain HTML, CSS and JavaScript (ES modules). No build step, no frameworks, no external requests.
- Hosted as-is on GitHub Pages (works under a sub-path such as `https://<user>.github.io/Test-Studying/`).
- Progress is saved in the browser's `localStorage` on that device only (keys start with `tsq.v1.`).
  Nothing is sent anywhere.

## Features

- **Home**: one card per test. Before the first attempt it shows the bank size and number of topics; after
  that, best and last score (with an up/down arrow), how many of the bank's questions she has explored,
  the number of tests taken and her weakest topic.
- **Teacher's questions in every test**: a test can set `"core": {"sources": ["practice-test", "review-mc"], "perTest": 5}`
  in `tests/tests.json`. For Science 7, 5 of every 10 questions come from the teacher's practice test and review
  questions, and all 60 are used before any repeats.
- **Practise one topic**: from Home, Results or History she can start a 10-question test from a single topic.
  The topic list shows how she's doing on each one and suggests her weakest. Topic tests are labelled in
  History and count toward "Accuracy by topic", but not toward the main best/average scores. A test's topic
  order comes from `"sections"` in `tests/tests.json`.
- **Topic spread**: at most 2 questions from one topic and 2 diagram questions per test (relaxed only if the bank is too small).
- **Smart question picking**: follows the test's difficulty mix. Questions she has never seen come first,
  then the ones seen longest ago. Questions from the previous test are avoided, and no question repeats
  within a test. Question order and answer order are shuffled, except when `"shuffle": false`.
- **Question screen**: progress bar, difficulty badge, reading passages and tables, diagrams she can tap
  to zoom (two-pane layout in landscape so the passage or diagram stays in view), and big A/B/C/D answer
  cards. Diagram-label answers ("B", "E") show the label itself, and True/False show two big buttons. She taps an answer, then **Check answer**, then reads the
  explanation. There's no timer.
- **Resume**: if the page reloads or she leaves mid-test, the same test continues exactly where she stopped.
- **Results**: score, an encouraging message (confetti for 90%+, a smaller burst for a new personal best),
  progress chips ("New personal best!", "+2 since last time"), topics to review, and every question
  with her answer, the correct answer and the explanation.
- **History**: all attempts, a chart of recent scores, best and average, and accuracy per topic
  (weakest first), so a parent can see which topics need work. "Clear history" removes the scores.

## Run it locally

```sh
cd Test-Studying
python3 -m http.server 8000
# open http://localhost:8000/
```

(Opening `index.html` directly from the file system won't work, because browsers block `fetch()` of local files.)

To try it on the iPad before publishing, run the server on a computer on the same Wi-Fi and open
`http://<computer-ip>:8000/` in Safari.

## Add a new test

1. Add an entry to `tests/tests.json`:

   ```json
   {
     "id": "math7-integers",
     "title": "Integers",
     "subject": "Math 7",
     "description": "Adding, subtracting, multiplying and dividing integers.",
     "path": "tests/math7-integers/questions.json",
     "questionsPerTest": 10,
     "mix": { "easy": 3, "medium": 4, "hard": 3 }
   }
   ```

2. Create `tests/<id>/parts/` and put one or more JSON files of questions there
   (the format is in [`docs/QUESTION_FORMAT.md`](docs/QUESTION_FORMAT.md)). Diagrams go in
   `tests/<id>/images/` and are referenced as `"image": "images/name.png"`.
   If the test has its own list of sections, add them to `SECTIONS` in `tools/build.py`.

3. Validate and build the bank:

   ```sh
   python3 tools/build.py <id>           # validates parts/*.json and writes tests/<id>/questions.json
   python3 tools/build.py <id> --check   # validate only
   ```

4. Commit and push. The new test card appears on the home page.

> **Important:** the site only reads `tests/<id>/questions.json`. After **any** change to `parts/`,
> run `python3 tools/build.py <id>` again and commit the regenerated `questions.json`, or the
> changes won't show up. (Before going live, check that `questions.json` holds the full bank and not
> a small sample — the home card shows how many questions it found.)

Keep each test's `mix` adding up to `questionsPerTest`. If it adds up to more, the app scales it
down in proportion; if it adds up to less, the rest is filled from any difficulty.

The card colour and emoji come from the subject (Science = green, Math = blue, Social = orange,
English = pink, anything else = purple). You can also add an optional `"accent": "#rrggbb"` to a test
in `tests.json` to pick the colour.

## Enable GitHub Pages

1. Push this repository to GitHub.
2. On GitHub, go to **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to *Deploy from a branch*, choose the branch
   (for example `main`) and the folder `/ (root)`, then click **Save**.
4. After a minute or two the site is live at `https://<user>.github.io/<repo>/`.

The empty `.nojekyll` file tells GitHub Pages to serve the files as they are, without Jekyll.

**On the iPad:** open the site in Safari, tap **Share → Add to Home Screen**. It then opens full-screen
like an app. Scores are stored per browser, so keep using the same one: Safari and the Home Screen app
each keep their own history.

## Project layout

```
index.html              app shell (meta tags, icons, loads js/app.js)
manifest.webmanifest    "Add to Home Screen" settings
css/app.css             all styles (design tokens at the top)
js/app.js               router (#/, #/test/<id>, #/results, #/history[/<id>]) and screens
js/select.js            question-selection algorithm (pure, no DOM, unit-tested)
js/store.js             localStorage wrapper (versioned "tsq.v1.*" keys)
js/util.js              escaping, formatting and per-test theme helpers
icons/                  app icons (regenerate with: python3 tools/make_icons.py)
tests/                  tests.json + one folder per test (see docs/QUESTION_FORMAT.md)
tools/build.py          validates question parts and builds questions.json
tools/selftest.mjs      self-test for the selection algorithm
tools/make_icons.py     draws the icons with Pillow
```

## Tests for the selection algorithm

```sh
node tools/selftest.mjs                                         # 200 tests on a 300-question synthetic bank
node tools/selftest.mjs tests/science7-plants/questions.json    # also check against a real bank
```

It checks that each test has the right difficulty mix, has no duplicates, prefers unseen and
least-recently-seen questions, avoids the previous test, keeps `"shuffle": false` questions in order,
and that the correct answer is still marked correctly after shuffling. It also covers edge cases
(a difficulty running short, a bank smaller than one test, a missing mix, removed questions).

## Notes

- Clearing Safari's website data (or using Private Browsing) erases the history.
- History is per device. It doesn't sync between an iPad and another computer.
- `localStorage` keys are versioned (`tsq.v1.`). If the saved format ever changes, bump the
  prefix in `js/store.js`.
