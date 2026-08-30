---
title: Voice Agent QA
emoji: 🎙️
colorFrom: blue
colorTo: indigo
sdk: docker
app_port: 7860
pinned: false
---

# Voice Agent QA

I use this to check whether a change to a support agent fixes one call and breaks another. It works with transcripts, so you can test the agent's decisions without placing a call.

## Run locally

Use Node.js 22 and run these commands from the project folder.

```sh
npm ci
npm start
```

Open http://localhost:4170. The first start loads 12 synthetic calls into SQLite. Run `npm test` to run the tests.

## Check a change

Open **Review** and pick a call. Each caller line has an expected intent, tool and arguments. For example, when someone asks about order 48213, the agent should call `lookup_order` with that order number. Labels record reviewer feedback. Use **Edit call** to change the expected answer.

In **Runs**, pick a version and click **Run all calls**. The three built-in versions use keyword rules. On the original 19 caller turns they pass 13, 17 and 18 respectively.

Try 1.1.0 and 1.2.0, then open **Compare**. The score goes up by one, but two turns improved and one got worse. The newer rule matches “cancel” before it checks for appointments, so the agent tries to cancel an order.

## Connect an agent

Add an endpoint under **Agents**. For a local example, run `node examples/agent-server.js` in another terminal and enter `http://localhost:4200`. A hosted copy needs an endpoint reachable from the server.

The browser sends a run request to Express. `src/runs.js` reads the saved calls and sends each caller line to the agent in order, along with the earlier transcript, call ID, session ID and `dryRun: true`. Use a test endpoint that respects that flag and does not perform real actions.

The endpoint should return JSON like this.

```json
{"intent":"order_status","tool":"lookup_order","args":{"orderId":"48213"}}
```

`src/score.js` checks each answer. SQLite keeps the results and the expected answers from that run. `src/compare.js` matches turns by ID and flags edits between runs.

## Hosting

The Docker image listens on port 7860. Set `ADMIN_PASSWORD` as a secret before starting it (at least 12 characters). Open the app in its own tab and sign in as `admin`. Use **Team** to add people.

The default database is `data/workbench.db`. It includes agent credentials. Keep backups private and use persistent storage for anything you need to keep. A Space can lose local files when it restarts. Set `DB_FILE` to change the database path or `SAMPLE_DATA=off` to start a fresh database without sample calls or built-in agents.
