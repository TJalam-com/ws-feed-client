# ws-feed-client

Reconnecting WebSocket client for market data feeds. Zero dependencies, TypeScript, about 90 lines.

Exchange feeds fail in three ways a plain `new WebSocket()` does not handle:

1. **Silent dead connections.** The TCP link dies but no `close` event fires, so the price on screen just stops. A watchdog closes the socket when no message arrives for `staleMs`.
2. **Reconnect storms.** Every client retries at once after an outage. Backoff doubles each attempt, is capped, and has jitter.
3. **Gaps.** Messages missed while disconnected are gone. `resync()` runs after every (re)connect so you can load a REST snapshot and apply buffered deltas.

## Use

```ts
import { connectFeed } from "ws-feed-client";

const stop = connectFeed(
  "wss://stream.binance.com:9443/ws",
  { method: "SUBSCRIBE", params: ["btcusdt@depth"], id: 1 },
  {
    onMessage: (msg) => book.apply(msg),
    resync: async () => book.load(await fetchSnapshot()),
  },
  { staleMs: 15_000 }, // about 1.5x the feed's slowest normal gap
);

// later
stop();
```

Node 22+ and browsers have `WebSocket` built in. On older Node, pass `WebSocketImpl` from the `ws` package.

| Option | Default | Meaning |
|---|---|---|
| `staleMs` | 15000 | No message for this long = dead connection |
| `checkEveryMs` | 5000 | How often the watchdog checks |
| `baseBackoffMs` | 1000 | First retry delay, doubles each attempt |
| `maxBackoffMs` | 30000 | Retry delay cap |
| `WebSocketImpl` | `globalThis.WebSocket` | WebSocket class to use |

## Tests

```
npm test
```

A fake socket sends two messages and goes silent without a close event. The test checks the watchdog drops it, opens a second socket and resyncs on both. A control test shows the same feed stays dead with the watchdog off.

## Background

The full write-up, with sequence-number gap detection, server fan-out and feed testing: [Real-time market data with WebSockets](https://tjalam.com/blog/real-time-market-data-websockets-guide).

Built by [TJ Alam](https://tjalam.com), who builds [custom trading platforms](https://tjalam.com/trading-platform-development) and [broker and exchange API integrations](https://tjalam.com/broker-api-integration).

## License

MIT
