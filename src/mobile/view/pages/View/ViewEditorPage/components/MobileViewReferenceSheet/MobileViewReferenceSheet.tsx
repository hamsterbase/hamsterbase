import { ruleFields } from '@hamsterbase/domain';
import { Sheet } from '@hamsterbase-modules/ui-mobile';
import { localize } from '@/base/locales/nls';
import { ruleReference } from '@/core/filter/webpageRules';

export interface MobileViewReferenceSheetProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

/** 移动端筛选脚本语法参考底部抽屉：扁平分隔呈现字段、常量、运算符与方法说明。 */
export function MobileViewReferenceSheet({ open, onClose }: MobileViewReferenceSheetProps) {
  const [, ...otherReference] = ruleReference();

  return (
    <Sheet
      open={open}
      title={localize('view.reference')}
      closeLabel={localize('common.close')}
      data-testid="mobile-view-reference-sheet"
      onClose={onClose}
    >
      <div className="m-view-reference">
        <section className="m-view-reference-block">
          <h3 className="m-view-reference-heading">{localize('view.fields')}</h3>
          <div className="m-view-reference-fields">
            {Object.entries(ruleFields).map(([key, type]) => (
              <div key={key} className="m-view-reference-field">
                <code className="m-mono">{`item.${key}`}</code>
                <span className="m-mono">{type}</span>
              </div>
            ))}
          </div>
          <p className="m-view-reference-text">{localize('view.fieldNotes')}</p>
        </section>

        {otherReference.map(([label, body]) => (
          <section key={label} className="m-view-reference-block">
            <h3 className="m-view-reference-heading">{label}</h3>
            <p className="m-view-reference-text">{body}</p>
          </section>
        ))}
      </div>
    </Sheet>
  );
}
