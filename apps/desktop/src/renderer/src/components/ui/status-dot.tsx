import { cn } from '@/lib/utils';

type Status = 'idle' | 'ok' | 'warn' | 'error' | 'busy';

const COLORS: Record<Status, string> = {
  idle: 'bg-muted/40',
  ok: 'bg-success',
  warn: 'bg-warning',
  error: 'bg-error',
  busy: 'bg-accent animate-pulse',
};

export function StatusDot({
  status,
  className,
}: {
  status: Status;
  className?: string;
}): JSX.Element {
  return <span className={cn('inline-block h-2 w-2 rounded-full', COLORS[status], className)} />;
}
