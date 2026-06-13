import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

export interface MultiSelectOption {
  value: string;
  label: string;
  group?: string;
}

interface Props {
  options: MultiSelectOption[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  disabled?: boolean;
}

/**
 * Popover-style multi-select with grouped sections, a select-all / clear
 * toggle, and a value summary on the trigger. Click outside or press Esc
 * to close. Built without Radix because Select doesn't support multi and
 * pulling in Popover would be more weight than is worthwhile here.
 */
export function MultiSelect({
  options,
  value,
  onChange,
  placeholder,
  disabled,
}: Props): JSX.Element {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent): void => {
      if (!containerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const grouped = useMemo(() => groupOptions(options), [options]);
  const selectedSet = useMemo(() => new Set(value), [value]);
  const allSelected = options.length > 0 && value.length === options.length;
  const noneSelected = value.length === 0;

  const toggle = (v: string): void => {
    onChange(selectedSet.has(v) ? value.filter((x) => x !== v) : [...value, v]);
  };

  const summary = noneSelected
    ? (placeholder ?? t('parameters.select'))
    : allSelected
      ? t('parameters.allSelected', { count: options.length })
      : t('parameters.nSelected', { count: value.length });

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'flex h-9 w-full items-center justify-between rounded-md border border-input bg-surface px-3 py-1 text-sm text-foreground shadow-sm transition-colors',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background',
          'disabled:cursor-not-allowed disabled:opacity-50',
          noneSelected && 'text-muted',
        )}
      >
        <span className="truncate">{summary}</span>
        <ChevronDown size={14} className="ml-2 shrink-0 opacity-60" />
      </button>

      {open && (
        <div
          className={cn(
            'absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-y-auto rounded-md border border-border bg-surface shadow-lg',
          )}
        >
          <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-border bg-surface px-2 py-1.5 text-xs">
            <button
              type="button"
              className="text-accent hover:underline disabled:opacity-50"
              disabled={allSelected}
              onClick={() => onChange(options.map((o) => o.value))}
            >
              {t('parameters.selectAll')}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-muted hover:text-foreground disabled:opacity-50"
              disabled={noneSelected}
              onClick={() => onChange([])}
            >
              <X size={11} />
              {t('parameters.clear')}
            </button>
          </div>
          {grouped.map(({ group, items }) => (
            <div key={group ?? '__none__'}>
              {group && (
                <div className="border-b border-border bg-background/50 px-3 py-1 text-xs font-semibold uppercase tracking-wider text-muted">
                  {group}
                </div>
              )}
              {items.map((o) => {
                const checked = selectedSet.has(o.value);
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => toggle(o.value)}
                    className={cn(
                      'flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm transition-colors',
                      'hover:bg-hover',
                      checked && 'text-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border',
                        checked ? 'border-accent bg-accent text-white' : 'border-input',
                      )}
                    >
                      {checked && <Check size={11} strokeWidth={3} />}
                    </span>
                    <span className="truncate">{o.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
          {options.length === 0 && (
            <div className="px-3 py-3 text-center text-xs text-muted">
              {t('parameters.loading')}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function groupOptions(
  options: MultiSelectOption[],
): Array<{ group: string | undefined; items: MultiSelectOption[] }> {
  const groups = new Map<string, MultiSelectOption[]>();
  const ungrouped: MultiSelectOption[] = [];
  for (const o of options) {
    if (o.group) {
      const bucket = groups.get(o.group);
      if (bucket) bucket.push(o);
      else groups.set(o.group, [o]);
    } else {
      ungrouped.push(o);
    }
  }
  const sortedGroups = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const result = sortedGroups.map(([group, items]) => ({
    group: group as string | undefined,
    items,
  }));
  if (ungrouped.length > 0) result.push({ group: undefined, items: ungrouped });
  return result;
}
