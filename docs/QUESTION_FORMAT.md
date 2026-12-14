# Question format

Each test lives in `tests/<test-id>/`:

```
tests/
  tests.json                    # list of tests shown on the home page
  <test-id>/
    parts/*.json                # source question files (one per topic/author)
    images/*.png                # diagrams used by questions
    questions.json              # BUILT by tools/build.py from parts/ — do not edit by hand
```

## tests/tests.json

```json
[
  {
    "id": "science7-plants",
    "title": "Plants for Food and Fibre",
    "subject": "Science 7",
    "description": "Unit B practice: plant structures, soil, uses of plants and sustainability.",
    "path": "tests/science7-plants/questions.json",
    "questionsPerTest": 10,
    "mix": { "easy": 3, "medium": 4, "hard": 3 }
  }
]
```

## parts/*.json

A JSON array of question objects:

```json
{
  "id": "proc-007",
  "section": "Plant Processes",
  "difficulty": "medium",
  "type": "mc",
  "source": "new",
  "passage": "Optional text shown in a box above the question. May contain simple HTML: <p>, <ul>, <li>, <b>, <i>, <table>, <tr>, <th>, <td>, <sup>, <sub>, <br>.",
  "image": "images/flower-labelled.png",
  "imageAlt": "Flower diagram with parts marked A to F",
  "question": "Which process moves water from an area of high concentration to low concentration through a membrane?",
  "choices": ["Osmosis", "Transpiration", "Photosynthesis", "Active transport"],
  "answer": 0,
  "shuffle": true,
  "explanation": "Osmosis is the diffusion of WATER through a differentially permeable membrane."
}
```

Field rules:

| field | required | notes |
|---|---|---|
| `id` | yes | unique across the whole test, `prefix-NNN` |
| `section` | yes | one of the test's section names (see below) — used for "topics to review" on the results screen |
| `difficulty` | yes | `easy` \| `medium` \| `hard` |
| `type` | yes | `mc` (3–5 choices, normally 4) or `tf` (choices exactly `["True","False"]`) |
| `source` | yes | `new` \| `practice-test` \| `review-mc` |
| `group` | no | short tag shared by questions that give each other away (same data table, same fact with the same choices). A test never contains two questions from the same group. |
| `passage` | no | context box (scenario, data table, list) |
| `image`, `imageAlt` | no | path relative to the test folder |
| `question` | yes | the stem |
| `choices` | yes | array of strings |
| `answer` | yes | 0-based index into `choices` |
| `shuffle` | no | default `true`. Set `false` when order matters (True/False, "i, ii, iii", "All of the above", "Both a and b") |
| `explanation` | yes | 1–2 short sentences a grade 7 student understands; says WHY the right answer is right |

## Sections for science7-plants

- `Plant Structures`
- `Plant Processes`
- `Reproduction & Life Cycle`
- `Adaptations & Growing Conditions`
- `Plants in the Environment`
- `Uses of Plants`
- `Managing Living Resources`
- `Soil`
- `Soil Practices`
- `Yield & Technology`
- `Selective Breeding`
- `Pests & Pest Control`
- `Sustainability`

## Build

```
python3 tools/build.py science7-plants
```

Validates every part file and writes `questions.json`. Errors stop the build.
