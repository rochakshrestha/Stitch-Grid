import * as Comlink from 'comlink';
import {
  runProjectPartsAnalysis,
  runSingleChartAnalysis,
  type ProjectPartRawResult,
  type ProjectPartsAnalysisInput,
  type SingleChartAnalysisInput,
  type SingleChartAnalysisResult,
} from '@/lib/import-analysis';

export interface ImportWorkerApi {
  analyzeSingleChart(input: SingleChartAnalysisInput): SingleChartAnalysisResult;
  analyzeProjectParts(input: ProjectPartsAnalysisInput): ProjectPartRawResult[];
}

const api: ImportWorkerApi = {
  analyzeSingleChart: runSingleChartAnalysis,
  analyzeProjectParts: runProjectPartsAnalysis,
};

Comlink.expose(api);
