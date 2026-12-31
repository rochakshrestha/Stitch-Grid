import * as Comlink from 'comlink';
import type { ChartDoc } from '@stitchgrid/core';
import {
  findRepeatCandidates,
  summarizeLayerRepeats,
  type FindRepeatsReport,
  type FindRepeatOptions,
  type RepeatLayerSummary,
} from '@/lib/repeat-finder';
import type { RepeatWorkerApi } from '@/workers/repeat.worker';

let workerProxy: Comlink.Remote<RepeatWorkerApi> | null = null;
let workerFailed = false;

function getRepeatWorker(): Comlink.Remote<RepeatWorkerApi> | null {
  if (workerFailed || typeof Worker === 'undefined') return null;
  try {
    if (!workerProxy) {
      const worker = new Worker(new URL('../workers/repeat.worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('error', () => {
        workerFailed = true;
      });
      workerProxy = Comlink.wrap<RepeatWorkerApi>(worker);
    }
    return workerProxy;
  } catch {
    workerFailed = true;
    return null;
  }
}

/** Run the O(n) repeat-scanner in a Comlink Web Worker so large charts never stall the editor. */
export async function findRepeatCandidatesAsync(doc: ChartDoc, opts: FindRepeatOptions): Promise<FindRepeatsReport> {
  const proxy = getRepeatWorker();
  if (!proxy) return findRepeatCandidates(doc, opts);
  return proxy.findRepeatCandidates(doc, opts);
}

/** Summarize repeats across every layer off the main thread. */
export async function summarizeLayerRepeatsAsync(doc: ChartDoc, allowTransforms: boolean): Promise<RepeatLayerSummary[]> {
  const proxy = getRepeatWorker();
  if (!proxy) return summarizeLayerRepeats(doc, allowTransforms);
  return proxy.summarizeLayerRepeats(doc, allowTransforms);
}
