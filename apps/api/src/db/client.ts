import type { ChartDoc, ChartRecord } from '@stitchgrid/core';

export interface StoredVersion {
  id: number;
  chartId: string;
  version: number;
  note: string | null;
  snapshot: ChartDoc;
  createdAt: string;
}

export interface MemoryDb {
  charts: Map<string, ChartRecord>;
  versions: Map<string, StoredVersion[]>;
  nextVersionId: number;
}

export function createDb(_path?: string): { db: MemoryDb } {
  const db: MemoryDb = {
    charts: new Map<string, ChartRecord>(),
    versions: new Map<string, StoredVersion[]>(),
    nextVersionId: 1,
  };
  return { db };
}

export type AppDb = MemoryDb;
