# Voice Agent QA & Regression Workbench

A small Node.js and SQLite app for checking how a support-call voice agent behaves from one version to the next.

- Read call transcripts and save reviewer labels on each caller turn.
- Run a demo agent over every call and store what it did.
- Compare two saved runs to see which turns broke, which got fixed and which still fail.

All calls are made up. The agents are ordered keyword rules, not a language model, so the same version always gives the same result.

## Run it

Needs Node.js 20 or newer.

```
npm install
npm start
```

Open http://localhost:4170. The database is created at `data/workbench.db` on first start. Set `PORT` or `DB_FILE` to change either one.

```
npm test
```

## Try a comparison

1. On the Runs page, run agent 1.1.0 and then 1.2.0.
2. Open the Compare page.

Version 1.2.0 fixes two turns and breaks one: its wider cancel rule treats "cancel my appointment" as an order cancellation. That mistake is there on purpose so there is something to find.

| Agent | Passed | What changed |
| --- | --- | --- |
| 1.0.0 | 13 of 19 | Keyword rules, typed order numbers only |
| 1.1.0 | 17 of 19 | Spoken digits, remembers the order number, hands over to a person first |
| 1.2.0 | 18 of 19 | "Money back" and "don't want to cancel", plus the planted mistake |

## How scoring works

Each caller turn in `fixtures/calls.json` lists the expected intent, tool and arguments. A turn passes only if all three match. The agent sees the turns of a call in order and starts fresh on every call.

A run stores its own copy of the text and expected values. If you edit a fixture later, old runs keep their original score, and the Compare page marks turns where the fixture changed in between.

Reviewer labels record whether a person agrees with the expected result. They do not change the score.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Check the server is up |
| GET | `/api/catalog` | Known intents, tools, verdicts and agent versions |
| GET | `/api/calls?tag=` | List calls, optionally by tag |
| GET | `/api/calls/:id` | One transcript with its labels |
| PUT | `/api/turns/:id/labels` | Save a label, one per reviewer per turn |
| DELETE | `/api/labels/:id` | Delete a label |
| GET | `/api/runs` | List saved runs |
| POST | `/api/runs` | Run an agent: `{ "agentVersion": "1.1.0" }` |
| GET | `/api/runs/:id` | One run with every result |
| GET | `/api/compare?base=&candidate=` | Compare two runs |

To use Postman, import `postman/voice-agent-qa-workbench.postman_collection.json` and run the whole collection. Its requests include checks.

## Limits

- It works on text transcripts. There is no audio or speech recognition.
- There is no sign-in, so the server only listens on your own computer.
- Removing a call from the fixtures file does not remove it from an existing database. Delete `data/workbench.db` to start clean, which also deletes labels and runs.
