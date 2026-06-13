import { useCallback, useState, type DragEvent, type ReactNode } from 'react';
import { Upload } from 'lucide-react';
import { Trans, useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';

interface Props {
  onFile: (path: string) => void | Promise<void>;
  large?: boolean;
  icon?: ReactNode;
}

export function Dropzone({ onFile, large, icon }: Props): JSX.Element {
  const [over, setOver] = useState(false);
  const { t } = useTranslation();

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(true);
  }, []);
  const handleDragLeave = useCallback(() => setOver(false), []);
  const handleDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setOver(false);
      const file = e.dataTransfer.files[0];
      if (!file) return;
      const p = window.extractor.getDroppedFilePath(file);
      if (p) void onFile(p);
    },
    [onFile],
  );

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed text-center transition-colors',
        large ? 'px-16 py-14' : 'px-6 py-5',
        over
          ? 'border-accent bg-accent/5 text-foreground'
          : 'border-border bg-background text-muted',
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className="text-muted">{icon ?? <Upload size={24} />}</div>
      <div>
        <p className="text-base font-semibold text-foreground">{t('dropzone.title')}</p>
        <p className="mt-1 text-sm text-muted">
          <Trans
            t={t}
            i18nKey="dropzone.subtitle"
            components={{
              code: <code className="rounded bg-secondary px-1 py-0.5 font-mono text-xs" />,
            }}
          />
        </p>
      </div>
    </div>
  );
}
