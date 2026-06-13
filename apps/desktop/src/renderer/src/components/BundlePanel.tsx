import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  FolderOpen,
  Globe,
  KeyRound,
  Play,
  Square,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import type { CredentialsInput, InstalledBundle, RunEvent, RunStartInput } from '@shared/ipc';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { StatusDot } from '@/components/ui/status-dot';
import { ParameterField } from '@/components/ParameterField';
import { cn } from '@/lib/utils';

interface Props {
  bundle: InstalledBundle;
  onRemoved: () => void;
}

type CredsForm =
  | { method: 'api-key'; apiKey: string }
  | { method: 'oauth2-client-credentials'; clientId: string; clientSecret: string };

type CredsStatus =
  | { kind: 'idle' }
  | { kind: 'testing' }
  | { kind: 'ok' }
  | { kind: 'error'; message: string };

export function BundlePanel({ bundle, onRemoved }: Props): JSX.Element {
  const { t } = useTranslation();
  const allowed = bundle.manifest.auth.methods;
  const [creds, setCreds] = useState<CredsForm>(() =>
    allowed[0] === 'api-key'
      ? { method: 'api-key', apiKey: '' }
      : { method: 'oauth2-client-credentials', clientId: '', clientSecret: '' },
  );
  const [credsStatus, setCredsStatus] = useState<CredsStatus>({ kind: 'idle' });

  const [params, setParams] = useState<Record<string, unknown>>({});
  const [outputDir, setOutputDir] = useState<string>('');
  const [tenantBaseUrl, setTenantBaseUrl] = useState<string>(bundle.manifest.tenant?.baseUrl ?? '');
  const [runId, setRunId] = useState<string | undefined>();
  const [log, setLog] = useState<string[]>([]);
  const [lastOutputFiles, setLastOutputFiles] = useState<string[]>([]);
  const [endpointProgress, setEndpointProgress] = useState<Record<string, EndpointProgress>>({});
  const logRef = useRef<HTMLDivElement>(null);
  const stateLoaded = useRef(false);

  useEffect(() => {
    void window.extractor.loadCredentials(bundle.id).then((existing) => {
      if (!existing) return;
      if (existing.kind === 'api-key') {
        setCreds({ method: 'api-key', apiKey: existing.apiKey });
      } else {
        setCreds({
          method: 'oauth2-client-credentials',
          clientId: existing.clientId,
          clientSecret: existing.clientSecret,
        });
      }
      setCredsStatus({ kind: 'ok' });
    });
  }, [bundle.id]);

  useEffect(() => {
    stateLoaded.current = false;
    void window.extractor.getBundleState(bundle.id).then((state) => {
      if (state.lastParameters) setParams(state.lastParameters);
      if (state.lastOutputDir) setOutputDir(state.lastOutputDir);
      if (state.tenantBaseUrl != null) setTenantBaseUrl(state.tenantBaseUrl);
      stateLoaded.current = true;
    });
  }, [bundle.id]);

  useEffect(() => {
    if (!stateLoaded.current) return;
    const timer = setTimeout(() => {
      void window.extractor.setBundleState(bundle.id, {
        lastParameters: params,
        lastOutputDir: outputDir,
        tenantBaseUrl,
      });
    }, 400);
    return () => clearTimeout(timer);
  }, [bundle.id, params, outputDir, tenantBaseUrl]);

  useEffect(() => {
    const off = window.extractor.onRunEvent((event: RunEvent) => {
      setLog((l) => [...l, formatEvent(event)]);
      switch (event.kind) {
        case 'started':
          setLastOutputFiles([]);
          setEndpointProgress(
            Object.fromEntries(
              event.endpointIds.map((id) => [id, { id, state: 'queued', rows: 0, files: [] }]),
            ),
          );
          break;
        case 'endpoint-started':
          setEndpointProgress((prev) => ({
            ...prev,
            [event.endpointId]: {
              ...(prev[event.endpointId] ?? { id: event.endpointId, files: [] }),
              id: event.endpointId,
              state: 'running',
              rows: 0,
              files: [],
            },
          }));
          break;
        case 'progress':
          setEndpointProgress((prev) => {
            const cur = prev[event.endpointId];
            if (!cur) return prev;
            return { ...prev, [event.endpointId]: { ...cur, rows: event.rows } };
          });
          break;
        case 'endpoint-finished':
          setLastOutputFiles((prev) => [...prev, ...event.files]);
          setEndpointProgress((prev) => {
            const cur = prev[event.endpointId];
            if (!cur) return prev;
            return {
              ...prev,
              [event.endpointId]: {
                ...cur,
                state: 'done',
                rows: event.rows,
                files: event.files,
              },
            };
          });
          break;
        case 'endpoint-failed':
          toast.error(t('run.endpointFailed', { id: event.endpointId }), {
            description: event.error,
          });
          setEndpointProgress((prev) => {
            const cur = prev[event.endpointId];
            if (!cur) return prev;
            return {
              ...prev,
              [event.endpointId]: { ...cur, state: 'failed', error: event.error },
            };
          });
          break;
        case 'finished':
          setRunId(undefined);
          toast.success(t('run.finished'));
          break;
        case 'cancelled':
          setRunId(undefined);
          toast.info(t('run.cancelled'));
          break;
        case 'log':
          // already captured in the raw log array above
          break;
      }
    });
    return off;
  }, [t]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [log]);

  const toCredsInput = useCallback((): CredentialsInput => {
    if (creds.method === 'api-key') return { kind: 'api-key', apiKey: creds.apiKey };
    return {
      kind: 'oauth2-client-credentials',
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
    };
  }, [creds]);

  const testAndSave = useCallback(async () => {
    setCredsStatus({ kind: 'testing' });
    const input = toCredsInput();
    const test = await window.extractor.testCredentials(bundle.id, input);
    if (!test.ok) {
      setCredsStatus({ kind: 'error', message: test.error });
      toast.error(t('credentials.couldNotConnect'), { description: test.error });
      return;
    }
    await window.extractor.saveCredentials(bundle.id, input);
    setCredsStatus({ kind: 'ok' });
    toast.success(t('credentials.savedToast'));
  }, [bundle.id, toCredsInput, t]);

  const forgetCredentials = useCallback(async () => {
    const ok = await window.extractor.confirm({
      title: t('credentials.forgetConfirmTitle'),
      message: t('credentials.forgetConfirmMessage', { name: bundle.manifest.name }),
      detail: t('credentials.forgetConfirmDetail'),
      confirmLabel: t('credentials.forgetButton'),
      destructive: true,
    });
    if (!ok) return;
    await window.extractor.clearCredentials(bundle.id);
    setCreds(
      allowed[0] === 'api-key'
        ? { method: 'api-key', apiKey: '' }
        : { method: 'oauth2-client-credentials', clientId: '', clientSecret: '' },
    );
    setCredsStatus({ kind: 'idle' });
    toast.info(t('credentials.forgottenToast'));
  }, [allowed, bundle.id, bundle.manifest.name, t]);

  const canRun = useMemo(() => {
    if (credsStatus.kind !== 'ok') return false;
    if (!outputDir) return false;
    if (!tenantBaseUrl.trim()) return false;
    for (const p of bundle.manifest.parameters) {
      if (!p.required) continue;
      const v = params[p.name];
      if (p.type === 'dateRange') {
        const r = v as { from?: string; to?: string } | undefined;
        if (!r?.from || !r?.to) return false;
      } else if (p.type === 'apiFetched' && p.multiple) {
        if (!Array.isArray(v) || v.length === 0) return false;
      } else if (v == null || v === '') {
        return false;
      }
    }
    return true;
  }, [bundle.manifest.parameters, credsStatus, outputDir, params, tenantBaseUrl]);

  const start = useCallback(async () => {
    setLog([]);
    const input: RunStartInput = {
      bundleId: bundle.id,
      outputDir,
      parameters: params,
    };
    const { runId: id } = await window.extractor.startRun(input);
    setRunId(id);
  }, [bundle.id, outputDir, params]);

  const cancel = useCallback(async () => {
    if (!runId) return;
    await window.extractor.cancelRun(runId);
  }, [runId]);

  const remove = useCallback(async () => {
    const ok = await window.extractor.confirm({
      title: t('bundle.removeConfirmTitle'),
      message: t('bundle.removeConfirmMessage', { name: bundle.manifest.name }),
      detail: t('bundle.removeConfirmDetail'),
      confirmLabel: t('bundle.remove'),
      destructive: true,
    });
    if (!ok) return;
    await window.extractor.removeBundle(bundle.id);
    onRemoved();
    toast.info(t('bundle.removedToast'));
  }, [bundle.id, bundle.manifest.name, onRemoved, t]);

  const pickOutputDir = useCallback(async () => {
    const picked = await window.extractor.pickDirectory(outputDir || undefined);
    if (picked) setOutputDir(picked);
  }, [outputDir]);

  const openOutputDir = useCallback(async () => {
    if (!outputDir) return;
    try {
      await window.extractor.openPath(outputDir);
    } catch {
      toast.error(t('output.couldNotOpen'));
    }
  }, [outputDir, t]);

  return (
    <div className="mx-auto max-w-4xl px-8 py-8">
      <header className="mb-6 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{bundle.manifest.name}</h1>
          <p className="mt-1 text-sm text-muted">
            v{bundle.manifest.version}
            {tenantBaseUrl && <> · {tenantBaseUrl}</>}
          </p>
          {bundle.manifest.description && (
            <p className="mt-2 max-w-2xl text-sm text-muted">{bundle.manifest.description}</p>
          )}
        </div>
        <Button variant="ghost" size="sm" onClick={remove}>
          <Trash2 size={14} />
          {t('bundle.remove')}
        </Button>
      </header>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Globe size={12} />
            {t('tenant.title')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Label htmlFor={`tenant-url-${bundle.id}`}>{t('tenant.url')}</Label>
          <Input
            id={`tenant-url-${bundle.id}`}
            className="mt-1.5"
            value={tenantBaseUrl}
            placeholder={bundle.manifest.tenant?.baseUrl ?? t('tenant.placeholder')}
            onChange={(e) => {
              // Changing the tenant URL invalidates the previously-tested
              // credentials — force a re-test.
              setCredsStatus({ kind: 'idle' });
              setTenantBaseUrl(e.target.value);
            }}
          />
          <p className="mt-1.5 text-xs text-muted">{t('tenant.help')}</p>
        </CardContent>
      </Card>

      <Card className="mb-4">
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2">
            <KeyRound size={12} />
            {t('credentials.title')}
          </CardTitle>
          <CredsBadge status={credsStatus} />
        </CardHeader>
        <CardContent className="space-y-4">
          {allowed.length > 1 && (
            <div className="space-y-1.5">
              <Label>{t('credentials.method')}</Label>
              <Select
                value={creds.method}
                onValueChange={(v: string) => {
                  setCredsStatus({ kind: 'idle' });
                  setCreds(
                    v === 'api-key'
                      ? { method: 'api-key', apiKey: '' }
                      : { method: 'oauth2-client-credentials', clientId: '', clientSecret: '' },
                  );
                }}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {allowed.includes('api-key') && (
                    <SelectItem value="api-key">{t('credentials.methodApiKey')}</SelectItem>
                  )}
                  {allowed.includes('oauth2-client-credentials') && (
                    <SelectItem value="oauth2-client-credentials">
                      {t('credentials.methodOAuth')}
                    </SelectItem>
                  )}
                </SelectContent>
              </Select>
            </div>
          )}

          {creds.method === 'api-key' ? (
            <div className="space-y-1.5">
              <Label>{t('credentials.apiKey')}</Label>
              <Input
                type="password"
                value={creds.apiKey}
                onChange={(e) => {
                  setCredsStatus({ kind: 'idle' });
                  setCreds({ method: 'api-key', apiKey: e.target.value });
                }}
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>{t('credentials.clientId')}</Label>
                <Input
                  value={creds.clientId}
                  onChange={(e) => {
                    setCredsStatus({ kind: 'idle' });
                    setCreds({ ...creds, clientId: e.target.value });
                  }}
                />
              </div>
              <div className="space-y-1.5">
                <Label>{t('credentials.clientSecret')}</Label>
                <Input
                  type="password"
                  value={creds.clientSecret}
                  onChange={(e) => {
                    setCredsStatus({ kind: 'idle' });
                    setCreds({ ...creds, clientSecret: e.target.value });
                  }}
                />
              </div>
            </div>
          )}
          <div className="flex items-center gap-2 pt-1">
            <Button type="button" onClick={testAndSave} disabled={credsStatus.kind === 'testing'}>
              {credsStatus.kind === 'testing' ? t('credentials.testing') : t('credentials.test')}
            </Button>
            {credsStatus.kind === 'ok' && (
              <Button type="button" variant="ghost" size="sm" onClick={forgetCredentials}>
                {t('credentials.forget')}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {bundle.manifest.parameters.length > 0 && (
        <Card className="mb-4">
          <CardHeader>
            <CardTitle>{t('parameters.title')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {bundle.manifest.parameters.map((p) => (
              <ParameterField
                key={p.name}
                bundleId={bundle.id}
                parameter={p}
                value={params[p.name]}
                onChange={(v) => setParams((prev) => ({ ...prev, [p.name]: v }))}
              />
            ))}
          </CardContent>
        </Card>
      )}

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>{t('output.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Label>{t('output.directory')}</Label>
          <div className="mt-1.5 flex gap-2">
            <Input
              value={outputDir}
              onChange={(e) => setOutputDir(e.target.value)}
              placeholder={t('output.placeholder')}
            />
            <Button type="button" variant="outline" onClick={pickOutputDir}>
              <FolderOpen size={14} />
              {t('output.browse')}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={openOutputDir}
              disabled={!outputDir}
              title={t('output.openInFinder')}
            >
              <ChevronRight size={14} />
              {t('output.open')}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('run.title')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button onClick={start} disabled={!canRun || !!runId}>
              {runId ? (
                <>
                  <StatusDot status="busy" />
                  {t('run.running')}
                </>
              ) : (
                <>
                  <Play size={14} />
                  {t('run.start')}
                </>
              )}
            </Button>
            {runId && (
              <Button variant="outline" onClick={cancel}>
                <Square size={14} />
                {t('run.cancel')}
              </Button>
            )}
            {!runId && lastOutputFiles.length > 0 && (
              <Button variant="outline" onClick={openOutputDir}>
                <CheckCircle2 size={14} className="text-success" />
                {t('run.openFiles', { count: lastOutputFiles.length })}
              </Button>
            )}
          </div>

          <EndpointList
            bundle={bundle}
            progress={endpointProgress}
            onOpenFile={(file) => void window.extractor.openPath(file)}
          />

          <details className="rounded-md border border-border bg-background">
            <summary className="cursor-pointer select-none px-3 py-2 text-xs font-medium text-muted hover:text-foreground">
              {t('run.details')}
            </summary>
            <div
              ref={logRef}
              className={cn(
                'max-h-80 overflow-y-auto border-t border-border p-3',
                'whitespace-pre-wrap font-mono text-xs leading-relaxed',
                log.length === 0 && 'text-muted',
              )}
              style={{ minHeight: 120 }}
            >
              {log.length === 0 ? t('run.logsPlaceholder') : log.join('\n')}
            </div>
          </details>
        </CardContent>
      </Card>
    </div>
  );
}

interface EndpointProgress {
  id: string;
  state: 'queued' | 'running' | 'done' | 'failed';
  rows: number;
  files: string[];
  error?: string;
}

function EndpointList({
  bundle,
  progress,
  onOpenFile,
}: {
  bundle: InstalledBundle;
  progress: Record<string, EndpointProgress>;
  onOpenFile: (file: string) => void;
}): JSX.Element | null {
  const { t } = useTranslation();
  const items = bundle.manifest.endpoints
    .map((ep) => ({ ep, p: progress[ep.id] }))
    .filter((x): x is { ep: (typeof x)['ep']; p: EndpointProgress } => !!x.p);
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map(({ ep, p }) => (
        <li
          key={ep.id}
          className="flex items-center gap-3 rounded-md border border-border bg-background px-3 py-2"
        >
          <StatusDot status={progressDotStatus(p.state)} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium text-foreground">{ep.label}</div>
            <div className="truncate text-xs text-muted">{endpointSubtitle(p, t)}</div>
          </div>
          {p.state === 'done' && p.files.length > 0 && (
            <button
              type="button"
              onClick={() => onOpenFile(p.files[0]!)}
              className="text-xs text-accent hover:underline"
              title={p.files.join('\n')}
            >
              {p.files.length === 1
                ? t('run.openFile')
                : t('run.openFiles', { count: p.files.length })}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function progressDotStatus(state: EndpointProgress['state']): 'idle' | 'busy' | 'ok' | 'error' {
  switch (state) {
    case 'queued':
      return 'idle';
    case 'running':
      return 'busy';
    case 'done':
      return 'ok';
    case 'failed':
      return 'error';
  }
}

type TFunc = (key: string, options?: Record<string, unknown>) => string;

function endpointSubtitle(p: EndpointProgress, t: TFunc): string {
  switch (p.state) {
    case 'queued':
      return t('run.queued');
    case 'running':
      return p.rows > 0 ? t('run.rowsRunning', { count: p.rows }) : t('run.running');
    case 'done':
      return t('run.summaryRowsFiles', { rows: p.rows, files: p.files.length, count: p.rows });
    case 'failed':
      return t('run.failedWith', { error: p.error ?? 'unknown' });
  }
}

function CredsBadge({ status }: { status: CredsStatus }): JSX.Element {
  const { t } = useTranslation();
  if (status.kind === 'ok') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-success/30 px-2 py-0.5 text-xs text-success">
        <StatusDot status="ok" />
        {t('credentials.connected')}
      </span>
    );
  }
  if (status.kind === 'error') {
    return (
      <span
        className="inline-flex max-w-[18rem] items-center gap-1.5 rounded-full border border-error/30 px-2 py-0.5 text-xs text-error"
        title={status.message}
      >
        <StatusDot status="error" />
        <span className="truncate">{t('credentials.failed')}</span>
      </span>
    );
  }
  if (status.kind === 'testing') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted">
        <StatusDot status="busy" />
        {t('credentials.testingShort')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2 py-0.5 text-xs text-muted">
      <StatusDot status="idle" />
      {t('credentials.notConfigured')}
    </span>
  );
}

function formatEvent(event: RunEvent): string {
  switch (event.kind) {
    case 'started':
      return `▶ started ${event.runId} — ${event.endpointIds.length} endpoint(s)`;
    case 'log': {
      const prefix = event.level === 'error' ? '  ✗' : event.level === 'warn' ? '  ⚠' : '  ·';
      return `${prefix} ${event.message}`;
    }
    case 'endpoint-started':
      return `  · ${event.endpointId}: starting`;
    case 'progress':
      return `  · ${event.endpointId}: ${event.rows} row(s)`;
    case 'endpoint-finished':
      return `  ✓ ${event.endpointId}: ${event.rows} rows → ${event.files.join(', ')}`;
    case 'endpoint-failed':
      return `  ✗ ${event.endpointId}: ${event.error}`;
    case 'finished':
      return `■ finished ${event.runId}`;
    case 'cancelled':
      return `■ cancelled ${event.runId}`;
  }
}
