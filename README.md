# Alcovia assistant tools

An Express and TypeScript API with eight tools for teens, parents, and coaches.

## Run locally

From the repository root, use Node.js 22.16 or later.

```sh
npm ci
npm start
```

The API runs at `http://localhost:3000`. Run `npm test` to check the supplied examples, privacy rules, and action persistence.

## Try the API

- `GET /tools` lists the tools and their argument schemas.
- `POST /tools/list_sessions` accepts the JSON below. Read `ok` in the response to tell whether the call succeeded.
- `POST /reset` restores the original data and clears the local action log.

```json
{
  "caller_id": "P001",
  "role": "parent",
  "args": { "student_id": "ST001", "status": "upcoming" }
}
```

## Data and decisions

- **Access.** The upstream app authenticates callers. This service checks the caller's ID and role, then limits access to the teen's own data, a parent's linked children, or a coach's assigned students. Responses omit contact details and internal session notes. Internal FAQs are coach-only.
- **Data quality.** I found duplicate sessions, mixed date formats and time zones, and conflicting roadmap and progress records. The service deduplicates sessions, normalizes dates, preserves both records when they disagree, and uses the latest version of each FAQ.
- **Rescheduling.** The clock comes from `data/meta.json`. The service applies F017's 12-hour notice to both the original and proposed starts and counts up to three successful moves per student by action month in IST. Only upcoming scheduled sessions for active students can move. New times must avoid conflicts and the winter closure in F016.
- **Persistence.** A single process writes successful actions to `actions_log.jsonl` and replays the log on startup. Actions send no external messages. The reset endpoint is for local evaluation.
