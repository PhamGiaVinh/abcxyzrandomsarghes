import { DatabaseSync } from "node:sqlite";
import type { ReplyJob } from "./webhook.ts";

// Offline demo only. This transport never sends a message to Telegram.
export function openDemoOutbox(path: string) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS demo_replies (
      event_key TEXT PRIMARY KEY NOT NULL,
      club_id TEXT NOT NULL,
      chat_id INTEGER NOT NULL,
      job TEXT NOT NULL
    ) STRICT;
  `);
  const insert = db.prepare(`
    INSERT INTO demo_replies(event_key, club_id, chat_id, job)
    VALUES (?, ?, ?, ?) ON CONFLICT(event_key) DO NOTHING
  `);
  const scope = db.prepare(
    "SELECT club_id, chat_id FROM demo_replies WHERE event_key = ?",
  );
  const pending = db.prepare(
    "SELECT job FROM demo_replies WHERE club_id = ? ORDER BY rowid",
  );
  return {
    enqueueOnce(job: ReplyJob): Promise<void> {
      const result = insert.run(
        job.key,
        job.clubId,
        job.chatId,
        JSON.stringify(job),
      );
      if (!result.changes) {
        const prior = scope.get(job.key);
        if (prior?.club_id !== job.clubId || prior.chat_id !== job.chatId) {
          throw Error("demo reply scope mismatch");
        }
      }
      return Promise.resolve();
    },
    pending(clubId: string): ReplyJob[] {
      return pending.all(clubId).map((row) => JSON.parse(String(row.job)));
    },
    close: () => db.close(),
  };
}
