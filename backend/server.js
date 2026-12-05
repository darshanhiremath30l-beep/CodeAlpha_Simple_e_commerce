const env = require("./config/env");
const { closeDb } = require("./config/db");
const { initializeDatabase } = require("./db/init");
const createApp = require("./app");

initializeDatabase();

const app = createApp();
const server = app.listen(env.port, () => {
  console.log(`NovaCart backend running on http://127.0.0.1:${env.port} (${env.nodeEnv})`);
});

function shutdown(signal) {
  console.log(`\nReceived ${signal}. Closing NovaCart server...`);
  server.close(() => {
    closeDb();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
