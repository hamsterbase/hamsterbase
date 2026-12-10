import type { ReactNode } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useNavigate } from 'react-router';
import { localize } from '@/base/locales/nls';

export interface MobileTopBarProps {
  readonly backTo: string;
  /** 二级页标题：紧跟返回按钮显示，滚动时始终可见。 */
  readonly title?: ReactNode;
  readonly center?: ReactNode;
  readonly trailing?: ReactNode;
  readonly className?: string;
  readonly replaceBack?: boolean;
  readonly backDisabled?: boolean;
  readonly onBack?: () => void;
}

/** 悬浮毛玻璃顶栏：左侧返回按钮与可选页面标题，中部可选控件，右侧可选操作按钮。 */
export function MobileTopBar({
  backTo,
  title,
  center,
  trailing,
  className,
  replaceBack = false,
  backDisabled = false,
  onBack,
}: MobileTopBarProps) {
  const navigate = useNavigate();

  const handleBack = () => {
    if (backDisabled) return;
    if (onBack) {
      onBack();
      return;
    }
    if (
      !replaceBack &&
      window.history.state &&
      typeof window.history.state.idx === 'number' &&
      window.history.state.idx > 0
    ) {
      void navigate(-1);
    } else {
      void navigate(backTo, { replace: true });
    }
  };

  const classNames = ['m-topbar'];
  if (title) classNames.push('has-title');
  if (className) classNames.push(className);

  return (
    <header className={classNames.join(' ')}>
      <button
        type="button"
        className="m-glass m-back"
        aria-label={localize('common.back')}
        disabled={backDisabled}
        data-testid="mobile-back"
        onClick={handleBack}
      >
        <ChevronLeft aria-hidden size={19} strokeWidth={1.8} />
      </button>
      {title ? <h1 className="m-topbar-title">{title}</h1> : null}
      {center ? <div className="m-topbar-center">{center}</div> : null}
      {trailing ? <div className="m-topbar-actions">{trailing}</div> : null}
    </header>
  );
}
