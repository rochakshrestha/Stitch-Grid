import { useRef } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/api';
import {
  EMPTY_PRIMARY_DOC,
  GarmentStudioWorkspace,
} from '@/components/garment/GarmentStudioWorkspace';

export const Route = createFileRoute('/garments/$garmentId')({
  component: StandaloneGarmentPage,
});

function StandaloneGarmentPage() {
  const { garmentId } = Route.useParams();
  const queryClient = useQueryClient();

  const garmentQuery = useQuery({
    queryKey: ['garment-project', garmentId],
    queryFn: () => api.getGarment(garmentId),
  });

  if (garmentQuery.isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f4f5f7]">
        <span className="inline-flex items-center gap-2 rounded-xl border border-[#e4e7ec] bg-white px-5 py-3 text-sm font-medium text-[#161e24] shadow-[0_4px_16px_rgba(16,24,40,0.06)]">
          <Loader2 className="h-4 w-4 animate-spin text-[#22736c]" /> Loading garment project…
        </span>
      </div>
    );
  }

  if (garmentQuery.isError || !garmentQuery.data) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#f4f5f7] p-6 text-center">
        <h1 className="text-2xl font-semibold text-[#161e24]">Could not open garment project</h1>
        <p className="max-w-sm text-sm text-[#667085]">
          This garment project may have been deleted or the API is unavailable.
        </p>
        <Link
          to="/"
          className="inline-flex items-center rounded-lg border border-[#dce1e8] bg-white px-4 py-2 text-xs font-semibold text-[#161e24] transition hover:bg-[#f6f7f9]"
        >
          Back to studio
        </Link>
      </div>
    );
  }

  const record = garmentQuery.data;
  const versionRef = useRef<number>(record.version);
  versionRef.current = record.version;
  const saveQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const persistGarment = (patch: { title?: string; state?: import('@/lib/api').GarmentLayoutState }) => {
    const run = async () => {
      const updated = await api.updateGarment(garmentId, patch, versionRef.current);
      versionRef.current = updated.version;
      queryClient.setQueryData(['garment-project', garmentId], updated);
      void queryClient.invalidateQueries({ queryKey: ['garments'] });
      return updated;
    };
    const next = saveQueueRef.current.then(run, run);
    saveQueueRef.current = next.then(() => undefined, () => undefined);
    return next;
  };

  return (
    <GarmentStudioWorkspace
      key={garmentId}
      mode="project"
      studioKey={`project:${garmentId}`}
      title={record.title}
      primaryDoc={EMPTY_PRIMARY_DOC}
      initialLayout={record.state}
      initialSaved
      backLink={{ kind: 'home' }}
      onPersistLayout={(next) => persistGarment({ state: next })}
      onRenameTitle={(nextTitle) => persistGarment({ title: nextTitle })}
      onDuplicateProject={() => api.duplicateGarment(garmentId)}
      onDeleteProject={() => api.deleteGarment(garmentId, versionRef.current)}
    />
  );
}
