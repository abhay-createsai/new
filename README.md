# Finals Tracker · Semester III

Full-stack exam preparation tracker built with **Node.js**, built-in **`node:sqlite`**, and a **WebGL curling smoke** UI.

## Features
- **Today View (`#today`)**: Daily study checklist, unit short names (e.g. `DSA U3 · Linked Lists`), All/Left/Done filters, editable daily study plan (`Edit Day Plan`), personal goals, and day notes.
- **Calendar View (`#calendar`)**: 2nd tab with December 2026 & January 2027 month grids, subject filter pills, exam highlights, progress bars, and synced Day Inspector.
- **Subjects & Schedule (`#subjects`, `#plan`)**: Subject-wise syllabus checklists for DS, DSA, DE, OOPs, Python, and UHV plus a 22-day exam roadmap.
- **Focus Mode & EOD Summary**: Built-in 25m / 50m / Stopwatch study timer logging minutes to SQLite, plus an End-of-Day summary report with Markdown download, clipboard copy, `mailto:` draft, and browser notifications.

## Run Locally
Requires **Node.js >= 22** (uses built-in `node:sqlite`, zero external dependencies).

```bash
npm start
```
Then open `http://127.0.0.1:3456`.

## Tests
```bash
npm test
```
