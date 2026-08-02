# Voice Agent QA & Regression Workbench

[![Tests](https://github.com/Priyansh33398/voice-agent-qa-workbench/actions/workflows/test.yml/badge.svg)](https://github.com/Priyansh33398/voice-agent-qa-workbench/actions/workflows/test.yml)

A local tool for checking whether a change to a voice agent improves one type of support call while breaking another. It runs the same 12 synthetic calls (19 caller turns) through three deterministic agent versions, then compares their answers and scores.

**Stack:** Node.js, Express, SQLite, HTML, CSS, JavaScript

![Agent version comparison showing changed answers](docs/compare.png)

## What you can do

- Review an expected answer and save a label for each caller turn.
- Run all sample calls through an agent version.
- Compare two runs to find changed answers and possible regressions.
- Inspect run scores and the underlying call data.

| Review a turn | Browse saved runs |
| --- | --- |
| ![Review page with a saved label](docs/review.png) | ![Runs page with saved runs](docs/runs.png) |

## Run locally

Requires Node.js 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000. The SQLite database is created locally in the project data directory.

Run the test suite with:

```bash
npm test
```

## How the agents differ

The agents use ordered keyword rules rather than a language model. Their answers are repeatable, which makes it easier to see what changed between versions.

| Version | Change |
| --- | --- |
| 1.0.0 | Baseline rules for common support requests. |
| 1.1.0 | Adds more specific matches for several caller intents. |
| 1.2.0 | Changes the cancellation rule to match more broadly; the comparison includes cases where this can affect other intents. |

This is a small evaluation demo. The sample calls and answers are synthetic, and the rule-based agents do not represent a production voice system. Scores are useful for comparing these fixtures, not for measuring real customer outcomes.

## Project structure

- src/ — server routes, agent rules, run scoring, and comparisons
- fixtures/ — sample calls and expected answers
- test/ — automated tests
- public/ — browser interface
- docs/ — screenshots
- postman/ — API collection

For the route list and request examples, see [API and data flow](docs/data-flow.md)
