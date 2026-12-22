import { Outlet, createRootRoute } from '@tanstack/react-router';

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
});

function RootLayout() {
  return <Outlet />;
}

function NotFound() {
  return (
    <div className="paper-dots flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <div className="font-display text-7xl font-semibold text-coral">404</div>
      <h1 className="mt-3 font-display text-3xl font-semibold">This square is empty</h1>
      <p className="mt-2 max-w-md text-ink-soft">The page you were looking for isn’t part of this chart.</p>
      <a href="/" className="btn btn-dark mt-6">
        Back to StitchGrid
      </a>
    </div>
  );
}
