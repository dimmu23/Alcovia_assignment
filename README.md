# Alcovia assistant tools

Run from the repository root with Node.js 22.16+ and npm. Install once with `npm ci`, then start with **`npm start`**. The server listens on port 3000 unless `PORT` is set. Use `npm test` for isolated HTTP tests, `npm run typecheck` for static checks and `npm run build` to compile.

- `GET /tools` lists eight tools with descriptions and JSON Schema in `parameters`.
- `POST /tools/list_sessions` accepts JSON such as `{"caller_id":"P001","role":"parent","args":{"student_id":"ST001","status":"upcoming"}}`. Replace the tool name and arguments for other calls. Check `ok` even on HTTP 200. Malformed JSON returns 400.
- `POST /reset` restores the fixtures and clears the action log. This unauthenticated test endpoint is for local evaluation only.

### Access and data quality

The upstream app authenticates the caller. The service checks the ID against the claimed role and requires reciprocal parent or coach links. Teens access only themselves. Actions use the same scope. Contact details and internal notes (including an embedded instruction in S010) never enter tool results. Only coaches can search internal FAQs.

Name search ignores case and extra spaces and returns every authorized match. P004 has two children, ST008 has two parents and C02 has two Aaravs. Missing targets require clarification. ST015 has no roadmap (`not_found`) and no progress (empty list). ST002's roadmap and L057 disagree, so each tool preserves its source. Progress dates accept day-first fixture values and return ISO dates with inclusive filters.

### Time and actions

All business time comes from `meta.json` (21 Dec 2026, 10:00 IST). Compare instants across offsets. S057 is duplicated. S006 is past despite its scheduled label. Only the unfiltered list includes cancellations. Empty summaries become null. FAQ search ranks keyword and synonym matches after audience filtering and keeps the newest version per question (F017 and F018 supersede F002 and F003).

F017 requires 12 hours' notice and allows three moves a month. I apply notice to both starts and count successful moves per student by action month in IST. Only active students' upcoming scheduled sessions can move. Reject unchanged times, student or mentor overlaps and times touching the Dec 30–Jan 3 closure (F016). Adjacent sessions are allowed. Preserve existing S068 during the closure.

Run one process. Synchronous writes to `actions_log.jsonl` precede memory changes. Startup replays the log. Tasks and feedback stay local. Keep this log private and out of Git. The tests use temporary logs. The Rollup WebAssembly override avoids missing native binaries on Windows.
