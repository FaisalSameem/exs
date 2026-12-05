/**
 * Minimal browser environment for the smoke test.
 *
 * Imported before any React module so globals exist by the time React mounts.
 * jsdom has no layout engine and no ResizeObserver, so charts are given a fixed
 * width via the stub below — enough to prove they render without crashing.
 */

import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://localhost/',
  pretendToBeVisual: true,
});

const { window } = dom;

class ResizeObserverStub {
  private readonly callback: () => void;

  constructor(callback: () => void) {
    this.callback = callback;
  }

  observe(): void {
    this.callback();
  }

  unobserve(): void {
    // no-op
  }

  disconnect(): void {
    // no-op
  }
}

const globals: Record<string, unknown> = {
  window,
  document: window.document,
  navigator: window.navigator,
  HTMLElement: window.HTMLElement,
  HTMLInputElement: window.HTMLInputElement,
  Element: window.Element,
  Node: window.Node,
  Event: window.Event,
  KeyboardEvent: window.KeyboardEvent,
  DOMException: window.DOMException,
  getComputedStyle: window.getComputedStyle.bind(window),
  requestAnimationFrame: (cb: FrameRequestCallback) => window.setTimeout(() => cb(Date.now()), 16),
  cancelAnimationFrame: (handle: number) => window.clearTimeout(handle),
  ResizeObserver: ResizeObserverStub,
  IS_REACT_ACT_ENVIRONMENT: true,
};

for (const [key, value] of Object.entries(globals)) {
  try {
    Object.defineProperty(globalThis, key, {
      value,
      configurable: true,
      writable: true,
    });
  } catch {
    // Node defines a few of these as non-configurable; the app guards for the
    // APIs it needs, so a failed override is not fatal.
  }
}

// jsdom reports zero layout; give measured elements a usable width so the SVG
// charts take their normal path instead of the empty-state path.
Object.defineProperty(window.HTMLElement.prototype, 'clientWidth', {
  configurable: true,
  get() {
    return 360;
  },
});

// jsdom logs "Not implemented" for this; the app only needs it to not throw when
// resetting the scroll offset on tab change.
window.scrollTo = () => undefined;
