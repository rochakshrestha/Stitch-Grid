import { useEffect, useState } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { garmentDisplayName, type GarmentLayoutState } from '@stitchgrid/core';
import { api } from '@/lib/api';
import { seedInitialGarmentLayout } from '@/lib/garmentStudio';
import { GarmentStudioWorkspace } from '@/components/garment/GarmentStudioWorkspace';
import {
  DEFAULT_BASE_YARNS,
  loadBaseYarns,
  loadChartStudioMeta,
} from '@/lib/garmentPrefs';

export const Route = createFileRoute('/garment/$chartId')({
  component: GarmentStudioChartPage,
});

function GarmentStudioChartPage() {
  const { chartId } = Route.useParams();
  const queryClient = useQueryClient();

  const chartQuery = useQuery({
    queryKey: ['chart', chartId],
    queryFn: () => api.getChart(chartId),
  });
  const garmentQuery = useQuery({
    queryKey: ['garment', chartId],
    queryFn: () => api.getGarmentLayout(chartId),
  });

  const [initialState, setInitialState] = useState<{
    chartId: string;
    layout: GarmentLayoutState;
    saved: boolean;
  } | null>(null);

  const primaryDoc = chartQuery.data;

  // Hydrate initial state from DB (or seed practical default when first opened),
  // gently migrating any legacy browser-only prefs into the DB layout once.
  useEffect(() => {
    if (!primaryDoc || !garmentQuery.isFetched) return;
    if (initialState?.chartId === chartId) return;

    const saved = garmentQuery.data?.state;
    const base = saved ?? seedInitialGarmentLayout(primaryDoc, 'beanie');
    const legacyMeta = loadChartStudioMeta(chartId);
    const legacyYarns = loadBaseYarns();
    const isDefaultYarns =
      base.baseYarnSwatches.length === DEFAULT_BASE_YARNS.length &&
      base.baseYarnSwatches.every(
        (s, i) =>
          s.hex.toLowerCase() === DEFAULT_BASE_YARNS[i]?.hex.toLowerCase() &&
          s.label === DEFAULT_BASE_YARNS[i]?.label,
      );
    const hasLegacyCustomYarns =
      legacyYarns.length !== DEFAULT_BASE_YARNS.length ||
      legacyYarns.some(
        (s, i) =>
          s.hex.toLowerCase() !== DEFAULT_BASE_YARNS[i]?.hex.toLowerCase() ||
          s.label !== DEFAULT_BASE_YARNS[i]?.label,
      );

    let initial: GarmentLayoutState = base;
    let migrated = false;
    if (
      legacyMeta.garmentMode &&
      (legacyMeta.garmentMode === 'mittens' || legacyMeta.garmentMode === 'free') &&
      base.garment !== legacyMeta.garmentMode
    ) {
      initial = { ...initial, garment: legacyMeta.garmentMode };
      migrated = true;
    } else if (
      legacyMeta.garmentMode === 'sweater' &&
      legacyMeta.frontStyle === 'cardigan' &&
      (base.garment !== 'sweater' || base.sweater.frontStyle !== 'cardigan')
    ) {
      initial = {
        ...initial,
        garment: 'sweater',
        sweater: { ...initial.sweater, frontStyle: 'cardigan' },
      };
      migrated = true;
    }
    if (base.swatchWeightG === null && legacyMeta.swatchWeightG !== null) {
      initial = { ...initial, swatchWeightG: legacyMeta.swatchWeightG };
      migrated = true;
    }
    if (isDefaultYarns && hasLegacyCustomYarns) {
      initial = { ...initial, baseYarnSwatches: legacyYarns };
      migrated = true;
    }

    setInitialState({ chartId, layout: initial, saved: Boolean(saved) });

    if (migrated) {
      try {
        window.localStorage.removeItem(`stitchgrid.garment.meta.v1.${chartId}`);
        window.localStorage.removeItem('stitchgrid.garment.baseYarns.v1');
      } catch {
        /* ignore storage cleanup errors */
      }
      void api
        .saveGarmentLayout(chartId, initial)
        .then((res) => {
          queryClient.setQueryData(['garment', chartId], res);
        })
        .catch(() => {
          /* ignore background migration failure; edits will persist normally */
        });
    }
  }, [primaryDoc, garmentQuery.isFetched, garmentQuery.data, initialState, chartId, queryClient]);

  if (
    chartQuery.isPending ||
    garmentQuery.isPending ||
    (primaryDoc && initialState?.chartId !== chartId)
  ) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f5f7]">
        <span className="inline-flex items-center gap-2 rounded-xl border border-[#e4e7ec] bg-white px-5 py-3 text-sm font-medium text-[#161e24] shadow-[0_4px_16px_rgba(16,24,40,0.06)]">
          <Loader2 className="h-4 w-4 animate-spin text-[#22736c]" /> Loading Garment Studio…
        </span>
      </div>
    );
  }

  if (chartQuery.isError || !primaryDoc || !initialState) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#f4f5f7] p-6 text-center">
        <h1 className="text-2xl font-semibold text-[#161e24]">Could not open Garment Studio</h1>
        <p className="max-w-sm text-sm text-[#667085]">The source chart could not be loaded right now.</p>
        <Link
          to="/"
          className="inline-flex items-center rounded-lg border border-[#dce1e8] bg-white px-4 py-2 text-xs font-semibold text-[#161e24] transition hover:bg-[#f6f7f9]"
        >
          Back to studio
        </Link>
      </div>
    );
  }

  return (
    <GarmentStudioWorkspace
      key={chartId}
      mode="chart"
      studioKey={`chart:${chartId}`}
      title={primaryDoc.title}
      primaryDoc={primaryDoc}
      initialLayout={initialState.layout}
      initialSaved={initialState.saved}
      backLink={{ kind: 'chart', chartId: primaryDoc.id }}
      onPersistLayout={async (next) => {
        const res = await api.saveGarmentLayout(chartId, next);
        queryClient.setQueryData(['garment', chartId], res);
      }}
      onSaveAsProject={async (currentLayout) =>
        api.createGarment({
          fromChartId: chartId,
          title: `${primaryDoc.title} (${garmentDisplayName(currentLayout).toLowerCase()})`,
          state: currentLayout,
        })
      }
    />
  );
}
