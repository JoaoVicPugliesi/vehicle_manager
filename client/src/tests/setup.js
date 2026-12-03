import { webcrypto } from "node:crypto";
if (!globalThis.crypto.subtle)
  Object.defineProperty(globalThis.crypto, "subtle", {
    value: webcrypto.subtle,
  });
import { transferableAbortController } from "node:util";
// React Router passes its signal to Node's native Request in jsdom.
Object.defineProperty(globalThis, "AbortController", {
  configurable: true,
  value: class {
    constructor() {
      return transferableAbortController();
    }
  },
});
// Use the test browser's origin-scoped storage even on Node versions with a native storage global.
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: jsdom.window.localStorage,
});
