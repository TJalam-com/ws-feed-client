import { test } from "node:test";
import assert from "node:assert/strict";
import { connectFeed } from "../dist/index.js";

/** Fake socket: the first one sends 2 messages then goes silent with no close event. */
function fakeSockets() {
  const log = [];
  let n = 0;
  class FakeWS {
    constructor() {
      this.id = ++n;
      log.push(`open#${this.id}`);
      setTimeout(() => {
        this.onopen?.();
        const limit = this.id === 1 ? 2 : 100;
        let i = 0;
        const t = setInterval(() => {
          if (this.closed || i++ >= limit) return clearInterval(t);
          this.onmessage?.({ data: JSON.stringify({ s: this.id, i }) });
        }, 20);
      }, 5);
    }
    send() {}
    close() {
      this.closed = true;
      log.push(`close#${this.id}`);
    }
  }
  return { FakeWS, log, count: () => n };
}

function run(opts) {
  const { FakeWS, log, count } = fakeSockets();
  let resyncs = 0;
  const msgs = {};
  const stop = connectFeed(
    "wss://example",
    { sub: 1 },
    { onMessage: (m) => (msgs[m.s] = (msgs[m.s] ?? 0) + 1), resync: async () => void resyncs++ },
    { checkEveryMs: 50, baseBackoffMs: 10, maxBackoffMs: 400, WebSocketImpl: FakeWS, ...opts },
  );
  return new Promise((resolve) =>
    setTimeout(() => {
      stop();
      resolve({ log, sockets: count(), resyncs, msgs });
    }, 1500),
  );
}

test("watchdog drops a silent socket, reconnects and resyncs", async () => {
  const r = await run({ staleMs: 150 });
  assert.ok(r.log.includes("close#1"), r.log.join(" "));
  assert.equal(r.sockets, 2);
  assert.equal(r.resyncs, 2);
  assert.ok(r.msgs[2] > 5, JSON.stringify(r.msgs));
});

test("control: with the watchdog effectively off, the feed stays dead", async () => {
  const r = await run({ staleMs: 1e9 });
  assert.equal(r.sockets, 1);
  assert.equal(r.resyncs, 1);
  assert.equal(r.msgs[2], undefined);
});
