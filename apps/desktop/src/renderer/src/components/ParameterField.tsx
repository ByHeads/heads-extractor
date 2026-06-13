import { useEffect, useId, useState } from 'react';
import { RotateCw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Parameter } from '@heads-extractor/bundle-schema';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { MultiSelect, type MultiSelectOption } from '@/components/ui/multi-select';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

interface Props {
  bundleId: string;
  parameter: Parameter;
  value: unknown;
  onChange: (v: unknown) => void;
}

export function ParameterField({ bundleId, parameter, value, onChange }: Props): JSX.Element {
  const { t } = useTranslation();
  const p = parameter;
  const labelId = useId();

  if (p.type === 'boolean') {
    const checked = typeof value === 'boolean' ? value : p.default;
    return (
      <div className="flex items-start gap-2">
        <Checkbox
          checked={checked}
          onCheckedChange={onChange}
          aria-labelledby={labelId}
          className="mt-0.5"
        />
        <div className="flex flex-col gap-0.5">
          <Label id={labelId} className="cursor-pointer" onClick={() => onChange(!checked)}>
            {p.label}
          </Label>
          {p.description && <p className="text-xs text-muted">{p.description}</p>}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <Label>
        {p.label}
        {p.required && <span className="ml-1 text-error">*</span>}
      </Label>
      {p.type === 'string' && (
        <Input
          value={(value as string) ?? p.default ?? ''}
          placeholder={p.placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {p.type === 'number' && (
        <Input
          type="number"
          value={(value as number | undefined) ?? p.default ?? ''}
          min={p.min}
          max={p.max}
          step={p.step}
          onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))}
        />
      )}
      {p.type === 'date' && (
        <Input
          type="date"
          value={(value as string) ?? defaultDate(p.default) ?? ''}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {p.type === 'dateRange' && (
        <div className="grid grid-cols-2 gap-2">
          <Input
            type="date"
            value={(value as { from?: string } | undefined)?.from ?? p.defaultFrom ?? ''}
            onChange={(e) => onChange({ ...(value as object), from: e.target.value })}
          />
          <Input
            type="date"
            value={(value as { to?: string } | undefined)?.to ?? p.defaultTo ?? ''}
            onChange={(e) => onChange({ ...(value as object), to: e.target.value })}
          />
        </div>
      )}
      {p.type === 'enum' && (
        <Select value={(value as string) ?? p.default ?? ''} onValueChange={onChange}>
          <SelectTrigger>
            <SelectValue placeholder={t('parameters.select')} />
          </SelectTrigger>
          <SelectContent>
            {p.options.map((opt) => (
              <SelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {p.type === 'apiFetched' && (
        <ApiFetchedField bundleId={bundleId} parameter={p} value={value} onChange={onChange} />
      )}
      {p.description && <p className="text-xs text-muted">{p.description}</p>}
    </div>
  );
}

function ApiFetchedField({
  bundleId,
  parameter,
  value,
  onChange,
}: {
  bundleId: string;
  parameter: Extract<Parameter, { type: 'apiFetched' }>;
  value: unknown;
  onChange: (v: unknown) => void;
}): JSX.Element {
  const { t } = useTranslation();
  const [opts, setOpts] = useState<MultiSelectOption[]>([]);
  const [err, setErr] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);

  const load = async (): Promise<void> => {
    setLoading(true);
    setErr(undefined);
    try {
      const o = await window.extractor.fetchParameterOptions(bundleId, parameter.name);
      setOpts(o);
      // When `defaultAll: true` and the user hasn't picked anything yet,
      // pre-fill with every loaded option so a multi-select bundle defaults
      // to "filter is open to everything" rather than "filter is empty".
      if (parameter.multiple && parameter.defaultAll && !Array.isArray(value)) {
        onChange(o.map((opt) => opt.value));
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bundleId, parameter.name]);

  if (parameter.multiple) {
    const selected = Array.isArray(value) ? (value as string[]) : [];
    return (
      <div className="space-y-1">
        <div className="flex gap-2">
          <div className="flex-1">
            <MultiSelect
              options={opts}
              value={selected}
              onChange={onChange}
              disabled={loading}
              placeholder={loading ? t('parameters.loading') : t('parameters.select')}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={load}
            disabled={loading}
            title={t('parameters.reload')}
          >
            <RotateCw size={14} className={loading ? 'animate-spin' : ''} />
          </Button>
        </div>
        {err && <p className="text-xs text-error">{err}</p>}
      </div>
    );
  }

  const current = (value as string) ?? parameter.default ?? '';
  // Radix Select.Item rejects an empty value, so we use a sentinel for the
  // "clear" row and intercept it before it reaches the parameter state.
  const CLEAR = '__clear__';
  const handleChange = (v: string): void => {
    if (v === CLEAR) onChange(undefined);
    else onChange(v);
  };

  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <div className="flex-1">
          <Select
            value={current}
            onValueChange={handleChange}
            disabled={loading || opts.length === 0}
          >
            <SelectTrigger>
              <SelectValue
                placeholder={loading ? t('parameters.loading') : t('parameters.select')}
              />
            </SelectTrigger>
            <SelectContent>
              {current && (
                <SelectItem value={CLEAR} className="text-muted">
                  <span className="inline-flex items-center gap-1.5">
                    <X size={12} />
                    {t('parameters.clear')}
                  </span>
                </SelectItem>
              )}
              {opts.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={load}
          disabled={loading}
          title={t('parameters.reload')}
        >
          <RotateCw size={14} className={loading ? 'animate-spin' : ''} />
        </Button>
      </div>
      {err && <p className="text-xs text-error">{err}</p>}
    </div>
  );
}

function defaultDate(d?: string): string | undefined {
  if (!d) return undefined;
  if (d === 'today') return new Date().toISOString().slice(0, 10);
  if (d === 'yesterday') {
    const dt = new Date();
    dt.setDate(dt.getDate() - 1);
    return dt.toISOString().slice(0, 10);
  }
  if (d === 'startOfMonth') {
    const dt = new Date();
    dt.setDate(1);
    return dt.toISOString().slice(0, 10);
  }
  if (d === 'startOfYear') {
    const dt = new Date();
    dt.setMonth(0, 1);
    return dt.toISOString().slice(0, 10);
  }
  return d;
}
