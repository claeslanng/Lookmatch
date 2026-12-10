import * as Comlink from 'comlink';
import type { EngineApi } from './engine.worker';

let proxy: Comlink.Remote<EngineApi> | null = null;

/** Lazily-started singleton engine worker. */
export function engine(): Comlink.Remote<EngineApi> {
  if (!proxy) {
    const worker = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module', name: 'lookmatch-engine' });
    proxy = Comlink.wrap<EngineApi>(worker);
  }
  return proxy;
}
