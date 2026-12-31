import * as Comlink from 'comlink';
import type { ChartDoc } from '@stitchgrid/core';
import {
  findRepeatCandidates,
  summarizeLayerRepeats,
  type FindRepeatsReport,
  type FindRepeatOptions,
  type RepeatLayerSummary,
} from '@/lib/repeat-finder';

export interface RepeatWorkerApi {
  findRepeatCandidates(doc: ChartDoc, opts: FindRepeatOptions): FindRepeatsReport;
  summarizeLayerRepeats(doc: ChartDoc, allowTransforms: boolean): RepeatLayerSummary[];
}

const api: RepeatWorkerApi = {
  findRepeatCandidates,
  summarizeLayerRepeats,
};

Comlink.expose(api);
