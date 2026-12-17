import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import request from "supertest";
import { afterEach, beforeEach } from "vitest";
import { createApp } from "../src/app.js";
import { Store } from "../src/store/store.js";

export let app: ReturnType<typeof createApp>;
export let store: Store;
let dir: string;
export let log: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "alcovia-"));
  log = join(dir, "actions_log.jsonl");
  store = new Store(log);
  app = createApp(store);
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

export function events() {
  return existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((s) => JSON.parse(s))
    : [];
}

export async function call(tool: string, args: object, caller_id = "ST001", role?: string) {
  role ??= caller_id.startsWith("P") ? "parent" : caller_id.startsWith("C") ? "coach" : "teen";
  const response = await request(app)
    .post("/tools/" + tool)
    .send({ caller_id, role, args })
    .expect(200);
  return response.body;
}
