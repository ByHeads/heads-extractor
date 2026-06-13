import { useEffect, useState } from 'react';
import { Download, RotateCw, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { UpdaterStatus } from '@shared/ipc';
import { Button } from '@/components/ui/button';

export function UpdateBanner(): JSX.Element | null {
  const { t } = useTranslation();
  const [status, setStatus] = useState<UpdaterStatus>({ kind: 'idle' });
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    void window.extractor.getUpdaterStatus().then(setStatus);
    const off = window.extractor.onUpdaterStatus((s) => {
      setStatus(s);
      // Re-show the banner if a new state arrives after dismissal.
      setDismissed(false);
    });
    return off;
  }, []);

  if (dismissed) return null;
  if (status.kind === 'idle' || status.kind === 'checking' || status.kind === 'none') return null;

  if (status.kind === 'available') {
    return (
      <Banner
        icon={<Download size={14} />}
        message={t('update.available', { version: status.version })}
        onClose={() => setDismissed(true)}
      />
    );
  }
  if (status.kind === 'downloading') {
    return (
      <Banner
        icon={<RotateCw size={14} className="animate-spin" />}
        message={t('update.downloading', { version: status.version, percent: status.percent })}
        onClose={() => setDismissed(true)}
      />
    );
  }
  if (status.kind === 'downloaded') {
    return (
      <Banner
        icon={<Download size={14} />}
        message={t('update.ready', { version: status.version })}
        action={
          <Button size="sm" onClick={() => void window.extractor.restartForUpdate()}>
            {t('update.install')}
          </Button>
        }
        onClose={() => setDismissed(true)}
      />
    );
  }
  if (status.kind === 'error') {
    return (
      <Banner
        tone="error"
        message={t('update.error', { message: status.message })}
        onClose={() => setDismissed(true)}
      />
    );
  }
  return null;
}

function Banner({
  icon,
  message,
  action,
  onClose,
  tone = 'info',
}: {
  icon?: React.ReactNode;
  message: string;
  action?: React.ReactNode;
  onClose: () => void;
  tone?: 'info' | 'error';
}): JSX.Element {
  const { t } = useTranslation();
  const toneClass =
    tone === 'error'
      ? 'border-error/30 bg-error/10 text-error'
      : 'border-accent/30 bg-accent/10 text-foreground';
  return (
    <div
      className={`flex items-center gap-3 border-b px-4 py-2 text-sm ${toneClass}`}
      role="status"
    >
      {icon}
      <div className="flex-1">{message}</div>
      {action}
      <button
        type="button"
        onClick={onClose}
        title={t('update.dismiss')}
        className="rounded p-1 text-muted transition-colors hover:text-foreground"
      >
        <X size={14} />
      </button>
    </div>
  );
}
