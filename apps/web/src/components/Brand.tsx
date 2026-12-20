import { Link } from '@tanstack/react-router';
import { cn } from '@/lib/utils';

export function BrandMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('shrink-0', className)} aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="#1d2b2f" />
      <rect x="5" y="5" width="7" height="7" rx="1.6" fill="#e0603c" />
      <rect x="12" y="5" width="7" height="7" rx="1.6" fill="#f5c95b" />
      <rect x="19" y="5" width="8" height="7" rx="1.6" fill="#22736c" />
      <rect x="5" y="12" width="7" height="7" rx="1.6" fill="#f5c95b" />
      <rect x="12" y="12" width="15" height="7" rx="1.6" fill="#e0603c" />
      <rect x="5" y="19" width="22" height="8" rx="1.6" fill="#22736c" />
    </svg>
  );
}

export function Brand({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="group inline-flex items-center gap-2.5" aria-label="StitchGrid home">
      <BrandMark className="h-9 w-9 transition-transform duration-200 group-hover:-rotate-6" />
      <span className="font-display text-[23px] leading-none font-semibold tracking-tight text-ink">
        Stitch<span className="text-coral">Grid</span>
      </span>
    </Link>
  );
}
