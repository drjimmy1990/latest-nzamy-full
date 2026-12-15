import { setTimeout as delay } from "node:timers/promises";

// AbortSignal.timeout alone does not keep Node alive. Stand in for the open
// socket a real fetch would hold, but fail promptly if the caller omits abort.
export const stalledFetch: typeof fetch = async (_url, init) => {
  const signal = init?.signal;
  if (!signal) throw new Error("Expected a fetch cancellation signal");
  try {
    await delay(5_000, undefined, { signal });
  } catch (error) {
    // Node timers wrap the reason in AbortError. Fetch exposes it directly.
    signal.throwIfAborted();
    throw error;
  }
  throw new Error("Expected fetch to be aborted within five seconds");
};
