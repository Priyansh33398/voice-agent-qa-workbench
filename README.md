# Voice Agent QA & Regression Workbench

[![Tests](https://github.com/Priyansh33398/voice-agent-qa-workbench/actions/workflows/test.yml/badge.svg)](https://github.com/Priyansh33398/voice-agent-qa-workbench/actions/workflows/test.yml)

A new version of a voice agent can fix one thing and quietly break another. This app finds those breaks. It plays the same support calls through two versions of an agent and shows which answers changed.

**Built with:** Node.js, Express, SQLite, plain HTML/CSS/JavaScript, Postman

![Compare page showing one regressed turn and two fixed turns](docs/compare.png)

## What it does

| Review | Run |
| --- | --- |
| Read a support call and save your opinion on each expected answer. | Play all 12 calls through an agent version and score every answer. |
| ![Review page with a saved label](docs/review.png) | ![Runs page with the list of saved runs](docs/runs.png) |

Then **compare** two saved runs, as in the picture at the top, to see what broke, what got fixed and what still fails.

All calls are made up. The agents are simple keyword rules, not an AI model, so the same version always gives the same answers.

## Run it

You need Node.js 20, 22 or 24.

```
npm install
npm start
```

Open http://localhost:4170, then:

1. On **Runs**, run agent `1.1.0`, then agent `1.2.0`.
2. Open **Compare**. Version 1.2.0 fixes two turns but breaks "cancel my appointment". That bug is there on purpose, so there is something to find.

Run the tests with `npm test`.

## How it works

```mermaid
flowchart TD
    browser["public/<br>browser pages"]
    app["src/app.js<br>API routes"]
    compare["src/compare.js<br>compares two runs"]
    runs["src/runs.js<br>runs and scores an agent"]
    calls["src/calls.js<br>calls and labels"]
    fixtures["fixtures/calls.json<br>sample calls and<br>expected answers"]
    agents["src/agents.js<br>demo agents"]
    db[("SQLite")]

    browser <-->|requests and JSON replies| app
    app --> compare
    app --> runs
    app --> calls
    runs <-->|caller's words in,<br>answer out| agents
    runs <--> db
    calls <--> db
    fixtures -->|loaded at startup by<br>src/fixtures.js| db
```

### Follow one sentence through the code

The caller says: *"I need to cancel my appointment on Friday."*

1. **`fixtures/calls.json`** holds the sentence and the expected answer: intent `cancel_appointment`, tool `cancel_appointment`.
2. **`src/fixtures.js`** checks the file for typos and saves it to SQLite when the app starts.
3. You click **Run all calls**. The browser sends `POST /api/runs` to **`src/app.js`**, which calls `runAgent()`.
4. **`src/runs.js`** gives the sentence to the agent in **`src/agents.js`**. Version 1.2.0 answers `cancel_order`, because its "cancel" rule is too broad.
5. **`src/runs.js`** compares that with the expected answer, marks the turn as failed and saves it.
6. On the Compare page, **`src/compare.js`** sees that the turn passed in 1.1.0 and failed in 1.2.0, so it is marked **regressed**.

### Where everything is

Read the files in this order:

| File | Job |
| --- | --- |
| `src/server.js` | Starts the app |
| `src/app.js` | Lists every API route |
| `src/runs.js` | Runs an agent, scores it and saves the result |
| `src/agents.js` | The three demo agents and their rules |
| `src/compare.js` | Finds what changed between two runs |
| `src/calls.js` | Reads calls and saves reviewer labels |
| `src/validate.js` | Checks incoming requests |
| `src/db.js`, `src/schema.sql`, `src/fixtures.js` | Create the tables and load the sample calls |
| `src/catalog.js` | The allowed intents, tools and verdicts |
| `public/js/` | One file per page, plus `api.js` for requests and `dom.js` for shared helpers |

## The three agents

| Version | Passed | What changed |
| --- | --- | --- |
| 1.0.0 | 13 of 19 | Keyword rules, typed order numbers only |
| 1.1.0 | 17 of 19 | Understands "seven seven oh one four", remembers the order number, hands over to a person first |
| 1.2.0 | 18 of 19 | Understands "money back" and "don't want to cancel", but breaks appointment cancellation |

A turn passes only if the intent, the tool and the tool's arguments are all correct. The right tool with the wrong order number is a fail.

## Design choices

- **Rules instead of an AI model.** A test needs repeatable results. If an answer changes here, it is because the agent changed.
- **Each run keeps its own copy of the questions and expected answers.** Editing a call later does not rewrite old scores. The Compare page marks turns that were edited between runs.
- **A run is saved in one transaction.** If something fails halfway, no half-finished run is left behind.
- **Labels do not change the score.** They flag expected answers that look wrong, so a person can decide whether to fix them.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check that the server is up |
| GET | `/api/catalog` | List intents, tools, verdicts and agent versions |
| GET | `/api/calls?tag=` | List calls, optionally by tag |
| GET | `/api/calls/:id` | Get one call with its labels |
| PUT | `/api/turns/:id/labels` | Save a label, one per reviewer per turn |
| DELETE | `/api/labels/:id` | Delete a label |
| GET | `/api/runs` | List saved runs |
| POST | `/api/runs` | Run an agent: `{ "agentVersion": "1.1.0" }` |
| GET | `/api/runs/:id` | Get one run with every result |
| GET | `/api/compare?base=&candidate=` | Compare two runs |

To try it in Postman, import [`postman/voice-agent-qa-workbench.postman_collection.json`](postman/voice-agent-qa-workbench.postman_collection.json) and run the whole collection. It checks each response.

## Limits

- It works on written transcripts. There is no audio or speech recognition.
- There is no sign-in, so the server only accepts requests from your own computer.
- Data is saved in `data/workbench.db`. Deleting a call from the fixtures file does not remove it from there. Delete the database file to start fresh, which also deletes labels and runs.
