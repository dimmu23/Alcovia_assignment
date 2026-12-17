import express, { type ErrorRequestHandler } from "express";
import { z } from "zod";
import { Store } from "./store/store.js";
import { registry } from "./tools/registry.js";
import { authorize } from "./policies/access.js";
import { fail, ToolError } from "./shared/errors.js";

const envelope = z.strictObject({
  caller_id: z.string().min(1),
  role: z.enum(["teen", "parent", "coach"]),
  args: z.record(z.string(), z.unknown()),
});

export function createApp(store = new Store()) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json());

  app.get("/tools", (_req, res) => {
    res.json([...registry.values()].map((tool) => tool.spec));
  });

  app.post("/tools/:name", (req, res) => {
    const tool = registry.get(req.params.name);
    if (!tool) fail("not_found", "Unknown tool. Check GET /tools.");
    const request = envelope.safeParse(req.body);
    if (!request.success)
      fail("invalid_request", "Supply caller_id, role (teen, parent or coach) and an args object.");
    const { caller_id, role, args } = request.data;
    const access = authorize(store.data, { caller_id, role });
    const data = tool.run({ store, access }, args);
    res.json({ ok: true, data });
  });

  app.post("/reset", (_req, res) => {
    store.reset();
    res.json({ ok: true, data: {} });
  });

  const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof ToolError) {
      res.json({ ok: false, error: { code: err.code, message: err.message } });
      return;
    }
    const badInput = err.status >= 400 && err.status < 500;
    res.status(badInput ? 400 : 500).json({
      ok: false,
      error: {
        code: "invalid_request",
        message: badInput ? "Invalid request body." : "The service could not complete this request.",
      },
    });
  };
  app.use(handleError);
  return app;
}
