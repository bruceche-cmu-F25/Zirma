/** Stands in for voice/transcribe.py: says it is ready, then answers each recording with its byte count.
 * A recording of exactly 46 bytes makes it fail; one of 48 bytes is answered with the words it was given;
 * FAKE_EXIT_AFTER=n makes it quit after n answers; FAKE_READY_AFTER_MS=n makes loading take that long;
 * FAKE_HANG_ONCE=<file> makes the first run never get ready (a stalled download), and later runs ready at once. */
import { existsSync, statSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

const exitAfter = Number(process.env.FAKE_EXIT_AFTER ?? 0);
let answered = 0;
const hangOnce = process.env.FAKE_HANG_ONCE;
if (hangOnce && !existsSync(hangOnce)) {
  writeFileSync(hangOnce, "");
  await new Promise(() => setInterval(() => {}, 60_000));
}
await sleep(Number(process.env.FAKE_READY_AFTER_MS ?? 0));
console.log(JSON.stringify({ ready: true }));
for await (const line of createInterface({ input: process.stdin })) {
  const job = JSON.parse(line) as { id: string; wav: string; context: string };
  const size = statSync(job.wav).size;
  if (size === 48) console.log(JSON.stringify({ id: job.id, text: `context: ${job.context}`, ms: 1 }));
  else if (size === 46) console.log(JSON.stringify({ id: job.id, error: "cannot hear that", ms: 1 }));
  else console.log(JSON.stringify({ id: job.id, text: `heard ${size} bytes`, ms: 5 }));
  if (exitAfter && ++answered >= exitAfter) process.exit(0);
}
