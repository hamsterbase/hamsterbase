import { bindSheetDrag } from './bindSheetDrag';
import { sheetStyles as styles } from './styles';

export function SheetHandle({ disabled = false }: { disabled?: boolean }) {
  return <div ref={disabled ? undefined : bindSheetDrag} className={disabled ? styles.Handle : styles.DragHandle} aria-hidden="true" />;
}
