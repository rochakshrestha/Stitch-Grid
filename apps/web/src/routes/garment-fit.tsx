import { createFileRoute } from '@tanstack/react-router';
import { GarmentFitPrototype } from '@/components/GarmentFitPrototype';

export const Route = createFileRoute('/garment-fit')({
  component: GarmentFitPrototype,
});
