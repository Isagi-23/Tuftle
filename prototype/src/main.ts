import path from "node:path";
import { config } from "./config.ts";
import { shutdown as stopChecking } from "./connection.ts";
import { one } from "./db.ts";
import { startMail } from "./devmail.ts";
import { recover, shutdown } from "./loop.ts";
import { tick } from "./schedule.ts";
import { shutdown as stopSuggesting } from "./suggest.ts";
import { loginLink, server } from "./server.ts";
import { createWorkspace } from "./workspace.ts";
if (!config.mailUrl)
  config.mailUrl = (await startMail(path.join(config.dataDir, "pretend-mail.json"))).url;
if (!one("SELECT 1 FROM workspace")) createWorkspace("Personal");
await recover();
await new Promise<void>((r) => server.listen(config.port, "127.0.0.1", r)); // this computer only
console.log(`Open this link to log in (works once): ${loginLink()}`);
tick();
const timer = setInterval(() => {
  try {
    tick();
  } catch (e) {
    console.error("schedule check failed", e);
  }
}, config.tickMs);
let ending = false;
for (const s of ["SIGINT", "SIGTERM"] as const)
  process.on(s, async () => {
    if (ending) return;
    ending = true;
    clearInterval(timer);
    stopChecking();
    server.close();
    server.closeAllConnections();
    await Promise.all([shutdown(), stopSuggesting()]);
    process.exit(0);
  });
