/** Process totals for the existing memory sampler. Never retain request or user data. */
type Channel = "library" | "graph";
function counters() {
  return { active: 0, peak: 0, completed: 0, failed: 0, longestMs: 0, maxRssRiseMiB: 0 };
}

export function createSearchActivity() {
  const totals = { library: counters(), graph: counters() };
  return {
    start(channel: Channel, time: number, rss: number) {
      const group = totals[channel];
      group.peak = Math.max(group.peak, ++group.active);
      let finished = false;
      return (success: boolean, end: number, after: number) => {
        if (finished) return;
        finished = true;
        group.active--;
        group.completed++;
        if (!success) group.failed++;
        group.longestMs = Math.max(group.longestMs, Math.round(end - time));
        // Includes concurrent activity in this process. This is not per-query allocation.
        group.maxRssRiseMiB = Math.max(group.maxRssRiseMiB, Math.round((after - rss) / 1048576));
      };
    },
    sample() {
      const snapshot = { library: { ...totals.library }, graph: { ...totals.graph } };
      for (const group of Object.values(totals)) {
        Object.assign(group, counters(), { active: group.active, peak: group.active });
      }
      return snapshot;
    },
  };
}

// Instrumentation and route handlers can be in different Next.js bundles.
const shared = globalThis as typeof globalThis & { nzamySearchActivity?: ReturnType<typeof createSearchActivity> };
const activity = shared.nzamySearchActivity ??= createSearchActivity();
export const sampleSearchActivity = activity.sample;
export function beginSearchActivity(channel: Channel) {
  const finish = activity.start(channel, performance.now(), process.memoryUsage.rss());
  return (success: boolean) => finish(success, performance.now(), process.memoryUsage.rss());
}
