# JevStocks

Technical stock analysis that returns **calibrated probabilities instead of opinions**, and then
keeps score of how often those probabilities were right.

Built with TanStack Start, TypeScript, pnpm and shadcn/ui, on top of
[Jev](https://docs.typesafe.ai) — TypeSafe AI's System One model.

Shared code comes from the `@rtorcato/*` ecosystem rather than being re-implemented here:

| Package | Used for |
|---|---|
| [`react-common`](https://www.npmjs.com/package/@rtorcato/react-common) | theme provider behind the light/system/dark picker, `cn`, `useDebounce`, `useClickOutside` |
| [`js-common`](https://www.npmjs.com/package/@rtorcato/js-common) | `clamp`/`roundTo`/`average`/`sum` in the indicator math, `getUUIDv7` review ids, `safeJsonParse`, `getIsoWeekInfo`, `getENV`, `pick` for the dimension slices, `formatPrice` |
| [`browser-common`](https://www.npmjs.com/package/@rtorcato/browser-common) | localStorage wrapper behind the remembered chart range and horizon, clipboard for "copy review", fullscreen for the chart, `onShortcut` for the `/` search key |
| [`repo-tooling`](https://www.npmjs.com/package/@rtorcato/repo-tooling) | Biome, TypeScript and Vitest presets — `biome.json`, `tsconfig.json` and `vitest.config.ts` extend it and only override what TanStack Start needs |

---

## What makes this different from "ask an LLM about a stock"

A chat model answers a question about a chart with a paragraph. Jev is a *decision* model: you
hand it state and **typed questions**, and it returns numbers.

```ts
import { TypeSafeClient, choice, noul, score } from '@typesafe-ai/sdk'

const { answers } = await client.systemOne({
  state: featureSnapshot,                       // RSI, MACD, ATR, volume, the last 20 bars…
  questions: {
    direction: noul('The close 5 sessions out will be higher than the latest close.'),
    regime: choice('Which regime describes the price structure?', { strong_uptrend: '…', … }),
    conviction: score('How strong is the evidence for that direction?', ['none', 'weak', …]),
  },
})

answers.direction.noul      // 0.63  - a probability, not a vibe
answers.regime.probabilities// { strong_uptrend: 0.51, range_bound: 0.28, … }
answers.conviction.score    // 2.4 on a 0-3 rubric, with its own confidence
```

Because the output is a probability, it can be **scored**. That is the point of the
[Reviews page](#reviews--calibration).

## The review pipeline

A review is not one big prompt. It runs in three stages, so each question is narrow enough to be
answerable and the expensive ones only get asked where there is something to answer.

```
                  ┌─────────────┐
  price history → │  1. TRIAGE  │  one call: regime, is this actionable, and
                  └──────┬──────┘  which of the five dimensions are informative?
                         │
              policy.ts picks the top dimensions
                         │  (≥50% informative, min 2, max 4)
          ┌──────────────┼──────────────┬──────────────┐
          ▼              ▼              ▼              ▼
     ┌─────────┐   ┌──────────┐   ┌──────────┐   ┌──────────────┐
     │  Trend  │   │ Momentum │   │Volatility│   │Participation │   2. DEEP PASS
     └────┬────┘   └────┬─────┘   └────┬─────┘   └──────┬───────┘   one call each,
          │             │              │                │           on its own slice
          └─────────────┴──────┬───────┴────────────────┘           of the state
                               ▼
                  ┌─────────────────────────┐
                  │  3. VERDICT             │  one call, told what the
                  │  direction · conviction │  dimensions found
                  │  risk · resolution      │
                  └────────────┬────────────┘
                               ▼
                   saved to the review store
                   → settled against real closes when the horizon elapses
```

**Why staged?** Triage is cheap and decides where to spend. Each dimension then reasons over only
its own evidence — the trend questions never see volume, the volume questions never see moving
averages — which produces better answers than one call staring at forty unrelated numbers. Total
cost is bounded at 6 calls; at Jev's published rate that is well under a hundredth of a cent per
review.

Each dimension answers the same four things, so the results compose: **mechanism** (what is
happening), **stance** (which way it leans), **severity** (how much it matters, on an ordered
rubric) and **reliability** (whether this reading can be trusted on *this* chart).

### Findings, not prose

A code review emits issues with severity; this emits **findings** — "RSI at 78 — overbought",
severity 2.6/3, with the numbers that triggered it. Two kinds, always labelled:

| Source | What it is |
|---|---|
| **Rule** | Plain arithmetic in [`rules.ts`](src/server/analysis/rules.ts). A golden cross either happened or it didn't; asking a model to confirm arithmetic is slower and worse. |
| **Jev** | Model judgement, with its own confidence and reliability attached. |

### Policy lives in code

Every threshold that turns a number into a decision is in
[`policy.ts`](src/server/analysis/policy.ts) — how informative a dimension must be to earn a deep
pass, what severity becomes a warning, what score becomes a signal. None of it is buried in
prompt text, so you can read it, test it, and change it without touching a question.

## Reviews & calibration

Every review is saved with the probability it asserted and the horizon it asserted it over. Once
that many sessions have elapsed, the app settles it against real closes and scores it:

- **Directional accuracy** — did the side of 50% match reality?
- **Brier score** — mean squared error of the probability. Lower is better; **0.25** is exactly
  what an always-50% forecaster gets, so that's the line to beat.
- **Calibration by bucket** — of the calls made at 70%, did roughly 70% come in?

A forecast nobody scores is entertainment. This is the part that tells you whether the thing
works.

> Reviews built on simulated data are never saved, so the track record can't be polluted.

## Running it

```bash
pnpm install
cp .env.example .env     # optional - add TYPESAFE_API_KEY for the Jev pipeline
pnpm dev                 # http://localhost:3000
```

The package manager is pinned in `packageManager`, so `corepack enable` is enough to get the
right pnpm. Build scripts are blocked by default in pnpm 10+; the two that genuinely need to run
(esbuild and lightningcss, both native) are allow-listed in `pnpm-workspace.yaml`.

Because the shared TypeScript preset turns on `noUncheckedIndexedAccess`, every array index in
the indicator math is proved present rather than assumed — which is exactly where an off-by-one
would otherwise hide.

**It works without an API key.** Charts, indicators, the deterministic rule set and a transparent
local heuristic all run offline; the Jev panels light up when a key is present.

### Configuration

Secrets and settings are deliberately separate:

| | Where | Why |
|---|---|---|
| API keys | `.env` only | Read on the server, never written to disk, never sent to the browser. The Settings page shows whether each key is *present*, and gives you no way to set one — so no request can persist a credential. |
| Preferences | `.data/jevstocks.json` | Provider, horizon and the two toggles, editable from the UI. `.env` supplies the defaults; once you change a setting in the UI, the stored value wins. |
| Your data | `.data/` | Watchlist and saved reviews. Nothing sensitive. |

`.data/` is gitignored, and so is every `.env` variant except the committed `.env.example`. If an
older build left keys in `.data/jevstocks.json`, the server strips them on the next read and logs
a warning — rotate those keys, since they had been written to disk.

| Script | |
|---|---|
| `pnpm dev` | Dev server on :3000 |
| `pnpm build` | Production build |
| `pnpm test` | 70 unit tests — indicator math, features, policy, pipeline staging, Brier scoring |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm check` | Biome lint + format |
| `pnpm check:fix` | Apply Biome's fixes |
| `pnpm verify` | typecheck + lint + tests, the one command CI runs |

### Market data

Yahoo Finance is the default and needs no key. Alpha Vantage and Finnhub are selectable in
Settings and take an API key each. If a provider is unreachable the app falls back to
deterministic simulated prices and says so, in a banner, on every page that shows them — it never
quietly invents numbers.

## Layout

```
src/
  lib/types.ts              shared domain types (client + server)
  server/
    market/                 provider adapters: yahoo, alphavantage, finnhub, demo
    analysis/
      indicators.ts         pure TA math - no I/O, fully unit tested
      features.ts           OHLCV → compact JSON state for Jev
      dimensions.ts         the five dimensions, their state slices and questions
      questions.ts          the verdict question set
      rules.ts              deterministic findings
      policy.ts             every threshold, in one readable file
      pipeline.ts           triage → deep pass → verdict
      predict.ts            verdict call + the no-key heuristic
    reviews.ts              review store, outcome resolution, Brier calibration
    store.ts                settings + watchlist (server-side JSON)
  fn/                       TanStack Start server functions
  routes/                   watchlist · symbol · reviews · settings
  components/               chart panels, review panel, theme picker, shadcn/ui
```

## Charts

Price, volume, RSI and MACD are **four stacked panels sharing one x-axis**, never one chart with
two y-scales. Price and volume live on incomparable scales, and twin axes let the author decide
where the lines appear to cross — the most common way a finance chart lies. The categorical
palette is validated for colour-vision deficiency and contrast in both light and dark mode, and
red/green only ever appear alongside a sign or a label, never as the sole carrier of meaning.

## This is not investment advice

It is a technical-analysis toy built on price history alone. It knows nothing about earnings,
news, or anything fundamental. Calibrated probabilities are still probabilities — and a model
that is well calibrated on the past is not thereby right about the future.
