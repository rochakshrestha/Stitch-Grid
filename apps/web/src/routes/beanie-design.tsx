import { createFileRoute } from '@tanstack/react-router';
import { BeanieDesignPrototype } from '@/components/BeanieDesignPrototype';

export const Route = createFileRoute('/beanie-design')({
  component: BeanieDesignPrototype,
});
