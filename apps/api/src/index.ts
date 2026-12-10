import { createApp } from "./app.js";
import { config } from "./config.js";
import { closeDb, getDb } from "./db/client.js";

const db = getDb();
const app = createApp({ db });

const server = app.listen(config.port, () => {
  console.log(`[virallens-api] listening on http://localhost:${config.port}`);
});

function shutdown() {
  server.close(() => {
    closeDb();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
