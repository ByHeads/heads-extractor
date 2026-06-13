import { Moon, Sun } from 'lucide-react';
import { useThemeStore } from '@/stores/theme';
import { cn } from '@/lib/utils';

export function ThemeToggle({ className }: { className?: string }): JSX.Element {
  const { theme, toggle } = useThemeStore();
  return (
    <button
      type="button"
      onClick={toggle}
      title={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
      className={cn(
        'rounded-md p-1.5 text-muted transition-colors hover:bg-hover hover:text-foreground',
        className,
      )}
    >
      {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
    </button>
  );
}
