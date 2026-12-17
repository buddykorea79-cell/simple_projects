const MAX_SECONDS = 999 * 60 + 59;

function normalizeSeconds(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 0;
  return Math.min(MAX_SECONDS, Math.max(0, Math.floor(number)));
}

/**
 * A deadline-based countdown. Call tick() to refresh its display state.
 * When the deadline passes it keeps running into negative time ("overtime").
 */
export class Countdown {
  #now;
  #durationMs = 5 * 60 * 1000;
  #remainingMs = this.#durationMs;
  #deadline = null;
  #status = 'idle';
  #ended = false;

  constructor({ now = () => Date.now() } = {}) {
    this.#now = now;
  }

  get durationMs() { return this.#durationMs; }
  /** Time left; negative once the deadline has passed. */
  get remainingMs() { return this.#remainingMs; }
  /** Time past the deadline (0 before it). */
  get overtimeMs() { return Math.max(0, -this.#remainingMs); }
  /** idle | running | paused | overtime */
  get status() { return this.#status; }
  /** True once the deadline has been reached in this run (also while paused). */
  get ended() { return this.#ended; }

  setDuration(seconds) {
    this.#durationMs = normalizeSeconds(seconds) * 1000;
    this.reset();
  }

  start() {
    if (this.#status === 'running' || this.#status === 'overtime') return;
    this.#deadline = this.#now() + this.#remainingMs;
    this.#status = this.#ended ? 'overtime' : 'running';
  }

  pause() {
    if (this.#status !== 'running' && this.#status !== 'overtime') return;
    this.tick();
    this.#status = 'paused';
    this.#deadline = null;
  }

  reset() {
    this.#status = 'idle';
    this.#remainingMs = this.#durationMs;
    this.#deadline = null;
    this.#ended = false;
  }

  /** Returns true exactly when this call reaches the deadline. */
  tick() {
    if (this.#status !== 'running' && this.#status !== 'overtime') return false;
    this.#remainingMs = Math.min(this.#durationMs, this.#deadline - this.#now());
    if (this.#remainingMs > 0 || this.#ended) return false;
    this.#ended = true;
    this.#status = 'overtime';
    return true;
  }
}

/** Countdown uses ceiling seconds; overtime counts whole seconds past zero with a minus sign. */
export function formatTime(milliseconds) {
  const value = Number(milliseconds);
  const ms = Number.isFinite(value) ? value : 0;
  const negative = ms < 0 && Math.floor(-ms / 1000) >= 1;
  const seconds = ms >= 0 ? Math.ceil(ms / 1000) : Math.floor(-ms / 1000);
  return {
    sign: negative ? '-' : '',
    minutes: String(Math.floor(seconds / 60)).padStart(2, '0'),
    seconds: String(seconds % 60).padStart(2, '0'),
  };
}
