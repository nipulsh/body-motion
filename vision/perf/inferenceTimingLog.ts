/**
 * Timing log for model inference on the main thread. Every `intervalMs` it prints one line per
 * model: calls per second, average / p95 / max time per call, and the share of wall time spent
 * inside the model ("busy"), so slow inference can be told apart from a low update rate.
 *
 * On in dev builds, in builds made with VITE_PERF_LOG=1, or after
 * `localStorage.setItem('bpsy.perfLog', '1')` and a reload.
 */

export interface TimingContext {
  delegate: string | null;
  model?: string;
  /** Bodies or hands the model found in this frame. */
  found?: number;
}

interface TimingLogOptions {
  intervalMs?: number;
  now?: () => number;
  log?: (message: string) => void;
  enabled?: boolean;
}

function readEnabledFlag(): boolean {
  const meta = import.meta as ImportMeta & { env?: Record<string, string | boolean | undefined> };
  const env = meta.env;
  const flag = env?.VITE_PERF_LOG;
  if (flag === true || flag === 'true' || flag === '1') return true;
  try {
    if (globalThis.localStorage?.getItem('bpsy.perfLog') === '1') return true;
  } catch {
    // Storage can be blocked; fall through to the build mode.
  }
  return Boolean(env) && env?.PROD !== true && env?.MODE !== 'production' && env?.MODE !== 'test';
}

let cachedEnabled: boolean | null = null;

export function perfLogEnabled(): boolean {
  if (cachedEnabled === null) cachedEnabled = readEnabledFlag();
  return cachedEnabled;
}

function percentile(sorted: readonly number[], fraction: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1);
  return sorted[Math.max(0, index)]!;
}

export class InferenceTimingLog {
  private readonly intervalMs: number;
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private readonly enabledOverride: boolean | undefined;
  private windowStart = -1;
  private durations: number[] = [];
  private foundTotal = 0;
  private foundCount = 0;
  private context: TimingContext = { delegate: null };

  constructor(
    private readonly label: string,
    options: TimingLogOptions = {},
  ) {
    this.intervalMs = options.intervalMs ?? 5000;
    this.now = options.now ?? (() => performance.now());
    this.log = options.log ?? ((message) => console.info(message));
    this.enabledOverride = options.enabled;
  }

  get enabled(): boolean {
    return this.enabledOverride ?? perfLogEnabled();
  }

  /** Start time for `end`, or null when logging is off (so callers skip the clock read). */
  start(): number | null {
    return this.enabled ? this.now() : null;
  }

  end(startedAt: number | null, context: TimingContext): void {
    if (startedAt === null) return;
    const finishedAt = this.now();
    if (this.windowStart < 0) this.windowStart = startedAt;
    if (context.delegate !== this.context.delegate || context.model !== this.context.model) {
      // A delegate or model switch starts a fresh window, so the numbers never mix two setups.
      this.flush(startedAt);
      this.windowStart = startedAt;
    }
    this.context = context;
    this.durations.push(finishedAt - startedAt);
    if (typeof context.found === 'number') {
      this.foundTotal += context.found;
      this.foundCount += 1;
    }
    if (finishedAt - this.windowStart >= this.intervalMs) {
      this.flush(finishedAt);
      this.windowStart = finishedAt;
    }
  }

  private flush(at: number): void {
    const calls = this.durations.length;
    if (calls === 0) return;
    const spanMs = Math.max(1, at - this.windowStart);
    const sorted = [...this.durations].sort((a, b) => a - b);
    const total = sorted.reduce((sum, d) => sum + d, 0);
    const setup = [this.context.delegate ?? '?', this.context.model].filter(Boolean).join(' ');
    const found = this.foundCount > 0 ? `, found ${(this.foundTotal / this.foundCount).toFixed(1)}/frame` : '';
    this.log(
      `[perf] ${this.label} (${setup}): ${calls} calls in ${(spanMs / 1000).toFixed(1)}s ` +
        `(${((calls * 1000) / spanMs).toFixed(1)}/s), avg ${(total / calls).toFixed(1)} ms, ` +
        `p95 ${percentile(sorted, 0.95).toFixed(1)} ms, max ${sorted[sorted.length - 1]!.toFixed(1)} ms, ` +
        `busy ${((100 * total) / spanMs).toFixed(0)}%${found}`,
    );
    this.durations = [];
    this.foundTotal = 0;
    this.foundCount = 0;
  }
}

/** One line when a landmarker is created: which delegate it ended up on, and why if it fell back. */
export function logDelegate(label: string, wanted: string, got: string, fallbackError?: unknown): void {
  if (got === wanted) {
    console.info(`[perf] ${label} landmarker running on ${got}`);
    return;
  }
  console.warn(`[perf] ${label} landmarker fell back to ${got} (wanted ${wanted}); inference will be slower.`, fallbackError);
}
