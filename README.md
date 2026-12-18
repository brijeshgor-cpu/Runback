# runback. — web beta

> Other running apps help you become a better runner. **Runback helps you become a runner again.**

A mobile-first, offline-capable web app for people returning to running. It runs entirely in the browser: no account, no server, no analytics. Health data never leaves the device.

## Run it

Any static file server works (ES modules and workers need `http://`, not `file://`):

```bash
cd runback
python3 -m http.server 8765        # then open http://localhost:8765
```

**Live beta:** https://runback.fc27-fpl.workers.dev

To redeploy after changes: `CF_ACCOUNT_ID=<id> CF_API_TOKEN=<token> python3 scripts/deploy.py` (bundles the site into a Cloudflare Worker). Any static host also works (Pages, Netlify, GitHub Pages). HTTPS is needed for offline support and "Add to Home Screen".

## Test it

```bash
python3 tests/make_fixtures.py tests/fixtures   # synthetic Apple Health exports (fictional)
npm test                                        # 32 unit tests: importer, ZIP64, merge, engines, Health sync, check-ins
node tests/e2e.cjs                              # browser end-to-end (needs the server above + Playwright)
node tests/e2e-manual.cjs                       # quick logging and the "Did you run?" check-in
node tests/e2e-native.cjs                       # the iOS app's screens, with a fake HealthKit bridge
```

The e2e test covers: onboarding with a ZIP import, comeback detection, totals matching records, re-importing the same data (no duplicates), rejecting a non-Health file, manual logging with reflection, milestone unlocks, refusing an implausible entry, accepting a planner suggestion, backup → delete everything → restore, and an empty dataset.

## Architecture

```
js/
  core/      dates, units, model (validation), storage (IndexedDB)
  import/    healthParser (streaming XML), zip (ZIP64 + DecompressionStream),
             exportReader, importWorker (Web Worker), merge (dedupe), importer
  engine/    comeback, thenNow, goals, momentum, planner, motivation,
             achievements, insights, derive (single source for every figure)
  ui/        screens and components (no framework)
  demo/      fictional, clearly-labelled demo dataset
  music.js   Comeback Playlist provider interface (links now, MusicKit later)
sw.js        offline app shell
```

- **Engines are pure functions** of `(workouts, settings, today)`. Every number on every screen comes from `engine/derive.js`, so Today, Journey, Progress and Insights always agree with the stored records. Achievements and goal progress are recomputed from records, never stored separately.
- **Importer**: streams the export in a Web Worker; only `<Workout>` elements are examined, so multi-GB files never sit in memory. It handles the legacy attribute format and the iOS 16+ `WorkoutStatistics` format, km/mi/m/yd, min/s/h, local time zones (runs are dated by local wall-clock time), missing distance/duration, indoor flags, elevation (cm/m), heart rate, step-derived cadence, and optional GPX route shapes. Implausible values are dropped, never guessed.
- **Duplicates**: the same workout (same start and duration) is never imported twice; a run recorded by two apps (≥50% time overlap) is kept once (richest record wins); a manual entry is replaced by its imported equivalent, keeping the reflection.
- **Storage**: two IndexedDB databases (`runback`, `runback-demo`) keep demo data apart from real data. The export file itself is not kept.

## Key rules (documented in code)

| Area | Rule |
|---|---|
| Comeback | A gap of ≥ 28 days (configurable) without recorded runs is a *potential* break. Data after the export date is not treated as inactivity. User confirms or overrides start date and baseline. |
| Consistent period | ≥ 6 runs, ≥ 28 days, ≥ 0.75 runs/week. |
| Then vs Now | Medians, same distance band, indoor and outdoor separate, ≥ 3 runs each side. 5K times only from runs of 4.98–5.25 km — never extrapolated. Heart rate is called "comparable" only when paces are within 4%. |
| Momentum (0–100) | Weekly goal 40 · chosen days 25 · weeks with a run 20 · coming back after a quiet week 15. Complete weeks in the last 28 days; extra/long/fast runs add nothing; paused weeks excluded; hidden until two full weeks. |
| Active week | At least min(2, weekly goal) runs. |
| Planner | Free windows between day start/end minus work (+commute on office days), commitments and 15-minute buffers. Uses only what the user entered — no calendar or weather in the web beta. |

## Manual logging first

Runback is manual-first: onboarding asks a few questions instead of importing, and Apple Health (export import on the web, live sync in the iPhone app) is optional, under Settings › Apple Health.

- **Log a run** offers one-tap *Same as last run* (copies duration, distance and indoor/outdoor) and 20/30/45-minute quick durations; distance is optional.
- **Check-in** (`js/engine/checkin.js`): if a planned run or usual running day in the last 3 days has nothing logged, Today asks “Did you run yesterday?” — *Yes · same as last*, *Yes, log it*, or *No, I didn’t*. Days before the runner joined are never asked about, each day is asked once, and no check-ins appear while Apple Health sync is on. Answers are kept 30 days and included in backups.

## iPhone app (Apple Health sync)

The same web app runs inside a native iOS shell (Capacitor 9, `ios/`). In the app, runs come straight from Apple Health — no export file.

- `ios/App/App/CapacitorView.swift` — the `RunbackHealth` plugin: read-only HealthKit access to running workouts (distance, heart rate, step-count cadence, elevation, indoor flag, time zone). Uses an anchored query, so each sync returns only runs added or deleted since the last one.
- `js/native/health.js` — detects the app and talks to the plugin. In a browser it reports "not native" and the export importer is used.
- `js/import/healthSync.js` — merges synced runs through the same validation and de-duplication as file imports (a run already imported from an export is matched, not duplicated). Runs deleted in Health are removed. Syncs on launch and whenever the app returns to the foreground.
- `.github/workflows/ios.yml` — builds on GitHub's Macs. Without Apple secrets it compiles a simulator build; with `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` and `APPLE_TEAM_ID` it signs the app and uploads it to TestFlight.

Local build on a Mac: `npm ci && npm run ios:sync`, then open `ios/App/App.xcodeproj`. (The Capacitor CLI needs Node 24+.)

Still to come natively: MusicKit, EventKit/WeatherKit inputs to `planner.js`, notifications driven by `motivation.js`, route shapes from `HKWorkoutRoute`.
