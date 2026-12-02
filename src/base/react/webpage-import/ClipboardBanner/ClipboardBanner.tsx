import { useRef, type ReactNode } from 'react';
import { Link2 } from 'lucide-react';
import { localize } from '@/base/locales/nls';
import './clipboardBanner.css';

/** 剪贴板链接的轻横幅：负责布局与横向轻扫关闭，保存与关闭按钮由各宿主按自身组件规范传入（保存在前）。 */
export function ClipboardBanner({
  url,
  actions,
  onDismiss,
}: {
  url: string;
  actions: ReactNode;
  onDismiss(): void;
}) {
  const swipe = useRef<{ id: number; x: number; y: number } | undefined>(undefined);
  return (
    <aside
      className="hb-clipboard-banner"
      aria-label={localize('import.detected')}
      data-testid="clipboard-banner"
      onPointerDown={(event) => {
        if (
          event.pointerType === 'touch' &&
          event.isPrimary &&
          !(event.target as Element).closest('button')
        )
          swipe.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }}
      onPointerCancel={() => {
        swipe.current = undefined;
      }}
      onPointerUp={(event) => {
        const start = swipe.current;
        if (start?.id !== event.pointerId) return;
        swipe.current = undefined;
        const dx = Math.abs(event.clientX - start.x);
        if (dx >= 54 && dx > Math.abs(event.clientY - start.y) * 1.5) onDismiss();
      }}
    >
      <span className="hb-clipboard-icon" aria-hidden>
        <Link2 size={15} strokeWidth={1.75} />
      </span>
      <span className="hb-clipboard-preview">
        <strong>{localize('import.detected')}</strong>
        <small>{url.replace(/^https?:\/\/(www\.)?/i, '')}</small>
      </span>
      <span className="hb-clipboard-actions">{actions}</span>
    </aside>
  );
}
