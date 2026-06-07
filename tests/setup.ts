/**
 * Global test setup: installs the fake chrome API, an in-memory IndexedDB, and
 * jest-dom matchers, and resets all shared state before every test so tests are
 * fully isolated.
 */

import 'fake-indexeddb/auto';
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';
import { fakeChrome, control } from './harness/fakeChrome';
import { IDBFactory } from 'fake-indexeddb';

// Expose the fake chrome API as the global the production code uses.
vi.stubGlobal('chrome', fakeChrome);

beforeEach(() => {
  control.reset();
  // Fresh IndexedDB per test.
  globalThis.indexedDB = new IDBFactory();
});

afterEach(() => {
  cleanup();
});
