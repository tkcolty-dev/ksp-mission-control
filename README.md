# Mission Control — KSP Assistant

A polished, AI-powered companion app for **Kerbal Space Program** (KSP1 + DLCs).

![mission-control](https://img.shields.io/badge/status-flight--ready-brightgreen) ![node](https://img.shields.io/badge/node-20%2B-blue)

## Features

- **AI Mission Specialist** — chat with Claude about orbital mechanics, mission planning, debugging your craft, anything KSP. Tutorial mode generates structured step-by-step lessons.
- **Visual Tutorial Generator** — pick a topic + difficulty + your controller and get a JSON-structured tutorial with navball cues, controller-specific inputs, and a recap checklist.
- **Calculators** — Tsiolkovsky Δv, TWR (per body), Hohmann transfer burns, orbital period.
- **Celestial Body Database** — every body in the Kerbol system with μ, SoI, day length, Δv from LKO, and tactical notes.
- **Parts Database** — full definition + how-to-use for every major part across **Stock**, **Making History**, and **Breaking Ground** DLCs (engines, tanks, command, science, robotics, utility). Filter by category, DLC, or full-text search.
- **Controls Reference** — keybindings for **PC**, **Xbox**, **PlayStation**, and **Steam Deck**.
- **Mission Log** — track planned, active, completed, and failed missions with Δv budgets and crew assignments.
- **Career Tracker** — funds, science, reputation, tech tier persisted per session.
- **Settings** — controller default, KSP version, difficulty, theme (Mission Green / Apollo Amber / Cyan Console).

## Stack

- **Backend:** Node.js + Express
- **AI:** Anthropic Claude API (`claude-opus-4-7`) with system-prompt caching
- **Persistence:** Postgres (auto-detected from CF service binding) or in-memory fallback
- **Cloud Foundry:** binds `claude-api` user-provided service for the API key, any `*postgres*` marketplace service for storage

## Run locally

```bash
npm install
ANTHROPIC_API_KEY=sk-ant-... PORT=8080 npm start
```

Then open http://localhost:8080.

## Deploy to Cloud Foundry

```bash
# create a postgres from the marketplace
cf create-service postgres on-demand-postgres-small ksp-postgres

# create a user-provided service holding your Claude API key
cf cups claude-api -p '{"api_key":"sk-ant-..."}'

# uncomment the `services:` block in manifest.yml, then:
cf push
```

The app auto-detects `VCAP_SERVICES` and wires the AI key + Postgres URL with no further config.

## Project layout

```
server.js              Express server + AI/DB integration
public/
  index.html           Single-page app shell
  css/styles.css       Mission-control aesthetic
  js/data.js           Bodies, parts (with DLC tags), controls
  js/app.js            Frontend logic
manifest.yml           CF manifest
```

## Credits

Inspired by Jeb's relentless optimism and the patience of every Kerbal who ever sat in a Mk1 capsule.
