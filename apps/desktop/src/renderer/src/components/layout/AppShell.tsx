import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { Plus } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import type { BundleImportResult, InstalledBundle } from '@shared/ipc';
import { Button } from '@/components/ui/button';
import { ThemeToggle } from '@/components/ui/theme-toggle';
import { LanguageToggle } from '@/components/ui/language-toggle';
import { HeadsLogo } from '@/components/ui/heads-logo';
import { Dropzone } from '@/components/Dropzone';
import { BundlePanel } from '@/components/BundlePanel';
import { UpdateBanner } from '@/components/UpdateBanner';
import { useThemeStore } from '@/stores/theme';
import { cn } from '@/lib/utils';

export function AppShell(): JSX.Element {
  const [bundles, setBundles] = useState<InstalledBundle[]>([]);
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  const theme = useThemeStore((s) => s.theme);
  const { t } = useTranslation();

  const refresh = useCallback(async () => {
    const list = await window.extractor.listBundles();
    setBundles(list);
    setActiveId((prev) => {
      if (list.length === 0) return undefined;
      if (prev && list.some((b) => b.id === prev)) return prev;
      return list[0]!.id;
    });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleImport = useCallback(
    async (filePath: string) => {
      const result: BundleImportResult = await window.extractor.importBundleFromPath(filePath);
      if (!result.ok) {
        const msg =
          result.issues
            .filter((i) => i.severity === 'error')
            .map((i) => `${i.path}: ${i.message}`)
            .join('\n') || 'bundle is invalid';
        toast.error(t('import.couldNot'), { description: msg });
        return;
      }
      const warnings = result.issues.filter((i) => i.severity === 'warning');
      if (warnings.length > 0) {
        toast.warning(t('import.withWarnings', { count: warnings.length }), {
          description: warnings.map((w) => `${w.path}: ${w.message}`).join('\n'),
        });
      } else {
        toast.success(t('import.success', { name: result.bundle?.manifest.name ?? '' }));
      }
      await refresh();
      if (result.bundle) setActiveId(result.bundle.id);
    },
    [refresh, t],
  );

  const handleImportViaPicker = useCallback(async () => {
    const picked = await window.extractor.pickBundleFile();
    if (picked) await handleImport(picked);
  }, [handleImport]);

  useEffect(() => {
    const offMenu = window.extractor.onMenuImportBundle(() => void handleImportViaPicker());
    const offOs = window.extractor.onBundleOpenFromOs((p) => void handleImport(p));
    return () => {
      offMenu();
      offOs();
    };
  }, [handleImportViaPicker, handleImport]);

  const active = bundles.find((b) => b.id === activeId);

  return (
    <div className="flex h-screen flex-col bg-background text-foreground">
      <UpdateBanner />
      <div className="flex flex-1 overflow-hidden">
        <Sidebar
          bundles={bundles}
          activeId={activeId}
          onSelect={setActiveId}
          onDropFile={handleImport}
          onImportViaPicker={handleImportViaPicker}
        />
        <main className="relative flex-1 overflow-y-auto">
          {/* Thin overlay strip at the very top of the main pane so the
              frameless window can be dragged from the right side too. */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 z-10 h-4"
            style={{ WebkitAppRegion: 'drag', pointerEvents: 'auto' } as CSSProperties}
          />
          {bundles.length === 0 ? (
            <EmptyState onFile={handleImport} />
          ) : active ? (
            <BundlePanel key={active.id} bundle={active} onRemoved={() => void refresh()} />
          ) : (
            <div className="flex h-full items-center justify-center text-sm text-muted">
              {t('empty.selectFromSidebar')}
            </div>
          )}
        </main>
      </div>
      <Toaster theme={theme} position="bottom-right" richColors closeButton />
    </div>
  );
}

interface SidebarProps {
  bundles: InstalledBundle[];
  activeId: string | undefined;
  onSelect: (id: string) => void;
  onDropFile: (path: string) => void | Promise<void>;
  onImportViaPicker: () => void | Promise<void>;
}

function Sidebar({
  bundles,
  activeId,
  onSelect,
  onDropFile,
  onImportViaPicker,
}: SidebarProps): JSX.Element {
  const [over, setOver] = useState(false);
  const { t } = useTranslation();

  return (
    <aside
      className={cn(
        'flex w-[268px] shrink-0 flex-col border-r border-border bg-background transition-colors',
        over && 'bg-accent/5',
      )}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (!file) return;
        const p = window.extractor.getDroppedFilePath(file);
        if (p) void onDropFile(p);
      }}
    >
      <div
        className="flex items-center justify-between border-b border-border py-4 pl-5 pr-2"
        style={{ WebkitAppRegion: 'drag' } as CSSProperties}
      >
        <HeadsLogo className="h-6 w-auto text-foreground" />
        <div
          className="flex items-center gap-0"
          style={{ WebkitAppRegion: 'no-drag' } as CSSProperties}
        >
          <LanguageToggle />
          <ThemeToggle />
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-3">
        <div className="mb-1.5 px-3 text-xs font-semibold uppercase tracking-wider text-muted">
          {t('sidebar.bundles')}
        </div>
        {bundles.length === 0 ? (
          <p className="px-3 py-4 text-xs text-muted">{t('sidebar.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {bundles.map((b) => {
              const isActive = b.id === activeId;
              return (
                <li key={b.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(b.id)}
                    className={cn(
                      'flex w-full flex-col items-start gap-0.5 rounded-md px-3 py-2 text-left text-sm transition-colors',
                      isActive ? 'bg-accent/10 text-accent' : 'text-foreground hover:bg-hover',
                    )}
                  >
                    <span className="truncate font-medium">{b.manifest.name}</span>
                    <span className="text-xs text-muted">
                      v{b.manifest.version} · {b.manifest.endpoints.length} endpoint
                      {b.manifest.endpoints.length === 1 ? '' : 's'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <div className="border-t border-border p-3">
        <Button
          variant="outline"
          size="sm"
          className="w-full"
          onClick={() => void onImportViaPicker()}
        >
          <Plus size={14} />
          {t('sidebar.import')}
        </Button>
      </div>
    </aside>
  );
}

function EmptyState({ onFile }: { onFile: (p: string) => void | Promise<void> }): JSX.Element {
  const { t } = useTranslation();
  return (
    <div className="flex h-full flex-col items-center gap-10 pl-10 pr-[80px] pt-20">
      <h1 className="title-gradient relative -top-[15px] mb-[62px] text-5xl font-bold">
        {t('app.extractor')}
      </h1>
      <Dropzone onFile={onFile} large />
      <p className="max-w-md text-center text-sm text-muted">{t('empty.intro')}</p>
    </div>
  );
}
