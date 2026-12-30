/**
 * src/stream/window.js
 *
 * Temporal window state manager supporting Tumbling, Sliding, and Session windows.
 * Coordinates window slice assignments, session merging, and watermark-driven triggers.
 */

export class TimeWindow {
  /**
   * @param {bigint} start Window start timestamp (inclusive)
   * @param {bigint} end Window end timestamp (exclusive)
   */
  constructor(start, end) {
    this.start = BigInt(start);
    this.end = BigInt(end);
  }

  covers(timestamp) {
    const ts = BigInt(timestamp);
    return ts >= this.start && ts < this.end;
  }

  id() {
    return `${this.start}-${this.end}`;
  }
}

export class WindowAssigner {
  /**
   * Assigns an event timestamp to one or more time windows.
   *
   * @param {bigint|number} timestamp
   * @returns {Array<TimeWindow>}
   */
  assignWindows(timestamp) {
    throw new Error("assignWindows must be implemented by subclass");
  }
}

export class TumblingWindowAssigner extends WindowAssigner {
  /**
   * @param {number} sizeMs Window duration in milliseconds
   * @param {number} [offsetMs=0] Window alignment offset
   */
  constructor(sizeMs, offsetMs = 0) {
    super();
    this.sizeMs = BigInt(sizeMs);
    this.offsetMs = BigInt(offsetMs);
    if (this.sizeMs <= 0n) throw new RangeError("Window size must be positive");
  }

  assignWindows(timestamp) {
    const ts = BigInt(timestamp);
    // BigInt remainder is signed; floor to the offset-aligned grid.
    const remainder = (ts - this.offsetMs) % this.sizeMs;
    const start = ts - (remainder < 0n ? remainder + this.sizeMs : remainder);
    const end = start + this.sizeMs;
    return [new TimeWindow(start, end)];
  }
}

export class SlidingWindowAssigner extends WindowAssigner {
  /**
   * @param {number} sizeMs Total window length
   * @param {number} advanceMs Step interval between consecutive windows
   */
  constructor(sizeMs, advanceMs) {
    super();
    this.sizeMs = BigInt(sizeMs);
    this.advanceMs = BigInt(advanceMs);
    if (this.sizeMs <= 0n) throw new RangeError("Window size must be positive");
    if (this.advanceMs <= 0n) throw new RangeError("Window advance must be positive");
  }

  assignWindows(timestamp) {
    const ts = BigInt(timestamp);
    const windows = [];
    // Floor onto the signed grid rather than truncating toward zero.
    const remainder = ts % this.advanceMs;
    const lastStart = ts - (remainder < 0n ? remainder + this.advanceMs : remainder);

    for (let start = lastStart; start > ts - this.sizeMs; start -= this.advanceMs) {
      windows.push(new TimeWindow(start, start + this.sizeMs));
    }

    return windows;
  }
}

export class WindowStateManager {
  /**
   * @param {WindowAssigner} assigner
   */
  constructor(assigner) {
    this.assigner = assigner;
    /** @type {Map<string, { window: TimeWindow, key: string, events: Array<object>, state: object }>} */
    this.activeWindows = new Map();
    this._expiry = [];
    this._ordinal = 0n;
    this._watermarkChecks = 0;
    this._orderingComparisons = 0;
  }

  workStats() {
    return { watermarkChecks: this._watermarkChecks, orderingComparisons: this._orderingComparisons };
  }

  _earlier(a, b) {
    this._orderingComparisons++;
    return a.entry.window.end < b.entry.window.end ||
      (a.entry.window.end === b.entry.window.end && a.ordinal < b.ordinal);
  }

  _pushExpiry(node) {
    const heap = this._expiry;
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = Math.floor((i - 1) / 2);
      if (!this._earlier(heap[i], heap[parent])) break;
      [heap[i], heap[parent]] = [heap[parent], heap[i]];
      i = parent;
    }
  }

  _popExpiry() {
    const heap = this._expiry;
    const root = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let best = i;
        if (l < heap.length && this._earlier(heap[l], heap[best])) best = l;
        if (r < heap.length && this._earlier(heap[r], heap[best])) best = r;
        if (best === i) break;
        [heap[i], heap[best]] = [heap[best], heap[i]];
        i = best;
      }
    }
    return root;
  }

  /**
   * Adds an event to all applicable windows.
   *
   * @param {string} key Grouping key
   * @param {object} event Stream event
   * @returns {Array<TimeWindow>} Assigned windows
   */
  addEvent(key, event) {
    const windows = this.assigner.assignWindows(event.timestamp);

    for (const win of windows) {
      const winKey = `${key}@${win.id()}`;
      let entry = this.activeWindows.get(winKey);
      if (!entry) {
        entry = {
          window: win,
          key,
          events: [],
          state: {},
        };
        this.activeWindows.set(winKey, entry);
        this._pushExpiry({ winKey, entry, ordinal: this._ordinal++ });
      }
      entry.events.push(event);
    }

    return windows;
  }

  /**
   * Triggers and returns all completed windows when watermark advances.
   *
   * @param {bigint|number} watermarkTs Current watermark timestamp
   * @returns {Array<{ window: TimeWindow, key: string, events: Array<object> }>} Triggered windows
   */
  advanceWatermark(watermarkTs) {
    const wm = BigInt(watermarkTs);
    const triggered = [];

    // Pop only completed windows. The previous Map scan emitted in insertion
    // order, not end-time order; restore that order over the triggered subset.
    const completed = [];
    while (this._expiry.length > 0) {
      this._watermarkChecks++;
      if (wm < this._expiry[0].entry.window.end) break;
      const node = this._popExpiry();
      if (this.activeWindows.get(node.winKey) !== node.entry) continue;
      this.activeWindows.delete(node.winKey);
      completed.push(node);
    }
    completed.sort((a, b) => {
      this._orderingComparisons++;
      return a.ordinal < b.ordinal ? -1 : a.ordinal > b.ordinal ? 1 : 0;
    });
    for (const { entry } of completed) {
      triggered.push({ window: entry.window, key: entry.key, events: entry.events });
    }

    return triggered;
  }
}
