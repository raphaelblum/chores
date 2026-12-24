import { createApp } from "./app.ts";
import { systemClock } from "./clock.ts";
import { dbPath, openDb } from "./db.ts";
import { homeAssistant } from "./homeassistant.ts";
import { startReminders } from "./reminders.ts";

/** Home Assistant kills an add-on that takes longer than ten seconds to stop. */
const SHUTDOWN_MS = 3000;

const port = Number(process.env.PORT ?? 8099);

const db = openDb();
const clock = systemClock();
const server = createApp(db, homeAssistant, clock);
const reminders = startReminders(db, homeAssistant, clock);

// The container has no init process (`init: false`), so Node is PID 1 and gets
// no default handling of signals: without this, every stop would be a kill.
let stopping = false;
function shutDown(signal: string): void {
  if (stopping) return;
  stopping = true;
  console.log(`${signal}: shutting down`);
  const remindersDone = reminders.stop();
  const timeIsUp = new Promise<void>((resolve) => setTimeout(resolve, SHUTDOWN_MS));
  // Requests and a push under way may finish; one that hangs doesn't hold up the stop.
  setTimeout(() => server.closeAllConnections(), SHUTDOWN_MS).unref();
  server.close(async () => {
    await Promise.race([remindersDone, timeIsUp]);
    db.close();
    process.exit(0);
  });
}
process.on("SIGTERM", shutDown);
process.on("SIGINT", shutDown);

server.listen(port, () => {
  console.log(`Chores at http://localhost:${port} · DB ${dbPath}`);
});
