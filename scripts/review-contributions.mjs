import { spawnSync } from "node:child_process";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

const { values, positionals: [database, receipt, ...extra] } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: "boolean", short: "h" },
    remote: { type: "boolean" },
    config: { type: "string" },
    "persist-to": { type: "string" },
    limit: { type: "string", default: "25" },
    offset: { type: "string", default: "0" },
  },
});

if (values.help || !database || extra.length) {
  console.log("Usage: node scripts/review-contributions.mjs <database> [receipt-id] [--remote] [--config path] [--persist-to path] [--limit 25] [--offset 0]");
  process.exit(values.help ? 0 : 1);
}

const limit = Number(values.limit);
const offset = Number(values.offset);
if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100 || !Number.isSafeInteger(offset) || offset < 0) {
  throw new Error("Use a limit between 1 and 100 and a nonnegative integer offset.");
}
if (receipt && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(receipt)) {
  throw new Error("Use the UUID shown on the submission receipt.");
}

const sql = receipt
  ? `SELECT id, kind, track, title, problem_slug, body, source, status, created_at FROM contributions WHERE id = '${receipt.toLowerCase()}'`
  : `SELECT id, kind, track, title, problem_slug, status, created_at FROM contributions WHERE status = 'pending' ORDER BY created_at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`;

const wrangler = fileURLToPath(new URL("../node_modules/wrangler/bin/wrangler.js", import.meta.url));
const args = [wrangler, "d1", "execute", database, values.remote ? "--remote" : "--local", "--json", "--command", sql];
if (values.config) args.push("--config", values.config);
if (values["persist-to"]) args.push("--persist-to", values["persist-to"]);
const result = spawnSync(process.execPath, args, { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
