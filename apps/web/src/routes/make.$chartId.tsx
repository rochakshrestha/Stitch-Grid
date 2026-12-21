import { createFileRoute } from '@tanstack/react-router';
import { MakeMode } from '@/components/make/MakeMode';

export const Route = createFileRoute('/make/$chartId')({
  component: MakePage,
});

function MakePage() {
  const { chartId } = Route.useParams();
  return <MakeMode chartId={chartId} />;
}
