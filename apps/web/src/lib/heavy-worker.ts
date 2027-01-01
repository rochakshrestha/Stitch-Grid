import * as Comlink from 'comlink';
import type { ChartDoc } from '@stitchgrid/core';
import {
  findRepeatCandidates,
  summarizeLayerRepeats,
  type FindRepeatsReport,
  type FindRepeatOptions,
  type RepeatLayerSummary,
} from '@/lib/repeat-finder';
import {
  runProjectPartsAnalysis,
  runSingleChartAnalysis,
  type ProjectPartRawResult,
  type ProjectPartsAnalysisInput,
  type SingleChartAnalysisInput,
  type SingleChartAnalysisResult,
} from '@/lib/import-analysis';
import type { RepeatWorkerApi } from '@/workers/repeat.worker';
import type { ImportWorkerApi } from '@/workers/import.worker';

let repeatProxy: Comlink.Remote<RepeatWorkerApi> | null = null;
let repeatWorkerFailed = false;

let importProxy: Comlink.Remote<ImportWorkerApi> | null = null;
let importWorkerFailed = false;

function resetRepeatWorker() {
  repeatWorkerFailed = true;
  repeatProxy = null;
}

function resetImportWorker() {
  importWorkerFailed = true;
  importProxy = null;
}

function getRepeatWorker(): Comlink.Remote<RepeatWorkerApi> | null {
  if (repeatWorkerFailed || typeof Worker === 'undefined') return null;
  try {
    if (!repeatProxy) {
      const worker = new Worker(new URL('../workers/repeat.worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('error', () => {
        resetRepeatWorker();
      });
      repeatProxy = Comlink.wrap<RepeatWorkerApi>(worker);
    }
    return repeatProxy;
  } catch {
    resetRepeatWorker();
    return null;
  }
}

function getImportWorker(): Comlink.Remote<ImportWorkerApi> | null {
  if (importWorkerFailed || typeof Worker === 'undefined') return null;
  try {
    if (!importProxy) {
      const worker = new Worker(new URL('../workers/import.worker.ts', import.meta.url), { type: 'module' });
      worker.addEventListener('error', () => {
        resetImportWorker();
      });
      importProxy = Comlink.wrap<ImportWorkerApi>(worker);
    }
    return importProxy;
  } catch {
    resetImportWorker();
    return null;
  }
}

/** Run the O(n) repeat-scanner in a Comlink Web Worker so large charts never stall the editor. */
export async function findRepeatCandidatesAsync(doc: ChartDoc, opts: FindRepeatOptions): Promise<FindRepeatsReport> {
  const proxy = getRepeatWorker();
  if (!proxy) return findRepeatCandidates(doc, opts);
  try {
    return await proxy.findRepeatCandidates(doc, opts);
  } catch {
    resetRepeatWorker();
    return findRepeatCandidates(doc, opts);
  }
}

/** Summarize repeats across every layer off the main thread. */
export async function summarizeLayerRepeatsAsync(doc: ChartDoc, allowTransforms: boolean): Promise<RepeatLayerSummary[]> {
  const proxy = getRepeatWorker();
  if (!proxy) return summarizeLayerRepeats(doc, allowTransforms);
  try {
    return await proxy.summarizeLayerRepeats(doc, allowTransforms);
  } catch {
    resetRepeatWorker();
    return summarizeLayerRepeats(doc, allowTransforms);
  }
}

/** Run photo downscaling, CIEDE2000 matching, and image-q dithering off the main thread. */
export async function analyzeSingleChartAsync(input: SingleChartAnalysisInput): Promise<SingleChartAnalysisResult> {
  const proxy = getImportWorker();
  if (!proxy) return runSingleChartAnalysis(input);
  try {
    return await proxy.analyzeSingleChart(input);
  } catch {
    resetImportWorker();
    return runSingleChartAnalysis(input);
  }
}

/** Analyze and dither all cropped parts of a multi-part import off the main thread. */
export async function analyzeProjectPartsAsync(input: ProjectPartsAnalysisInput): Promise<ProjectPartRawResult[]> {
  const proxy = getImportWorker();
  if (!proxy) return runProjectPartsAnalysis(input);
  try {
    return await proxy.analyzeProjectParts(input);
  } catch {
    resetImportWorker();
    return runProjectPartsAnalysis(input);
  }
}
