/**
 * Reconnecting WebSocket client for market data feeds.
 * Watchdog for silent dead connections, capped backoff with jitter,
 * and a resync hook (REST snapshot) after every (re)connect.
 * Guide: https://tjalam.com/blog/real-time-market-data-websockets-guide
 */
export type FeedHandlers = {
  onMessage: (msg: unknown) => void;
  /** Load a REST snapshot, then apply buffered deltas. Runs after every open. */
  resync: () => Promise<void>;
};

export type FeedOptions = {
  /** No message for this long means the connection is dead. About 1.5x the feed's slowest normal gap. */
  staleMs?: number;
  /** How often the watchdog checks the clock. */
  checkEveryMs?: number;
  /** First retry delay; doubles each failed attempt. */
  baseBackoffMs?: number;
  /** Retry delay never goes above this. */
  maxBackoffMs?: number;
  /** Pass a WebSocket class for Node < 22 (e.g. from the "ws" package) or for tests. */
  WebSocketImpl?: typeof WebSocket;
};

/** Connects and keeps the feed alive. Returns a function that stops it for good. */
export function connectFeed(
  url: string,
  subscribe: object,
  h: FeedHandlers,
  opts: FeedOptions = {},
): () => void {
  const {
    staleMs = 15_000,
    checkEveryMs = 5_000,
    baseBackoffMs = 1_000,
    maxBackoffMs = 30_000,
    WebSocketImpl = globalThis.WebSocket,
  } = opts;
  let ws: WebSocket | null = null;
  let attempt = 0;
  let lastMessage = Date.now();
  let stopped = false;
  let retry: ReturnType<typeof setTimeout> | undefined;

  const reconnect = () => {
    if (stopped) return;
    const cap = Math.min(maxBackoffMs, baseBackoffMs * 2 ** attempt++);
    retry = setTimeout(open, cap / 2 + Math.random() * (cap / 2)); // backoff with jitter
  };

  function open() {
    if (stopped) return;
    const sock = new WebSocketImpl(url);
    ws = sock;
    lastMessage = Date.now();
    sock.onopen = () => {
      attempt = 0;
      sock.send(JSON.stringify(subscribe));
      void h.resync();
    };
    sock.onmessage = (ev) => {
      lastMessage = Date.now();
      h.onMessage(JSON.parse(String(ev.data)));
    };
    sock.onerror = () => sock.close();
    sock.onclose = () => {
      if (ws === sock) ws = null;
      reconnect();
    };
  }

  // A dead TCP connection can stay "open" with no close event: watch the clock.
  const watchdog = setInterval(() => {
    if (ws && Date.now() - lastMessage > staleMs) {
      const dead = ws;
      ws = null;
      dead.onclose = null;
      dead.close();
      reconnect();
    }
  }, checkEveryMs);

  open();
  return () => {
    stopped = true;
    clearInterval(watchdog);
    clearTimeout(retry);
    if (ws) {
      ws.onclose = null;
      ws.close();
    }
  };
}
