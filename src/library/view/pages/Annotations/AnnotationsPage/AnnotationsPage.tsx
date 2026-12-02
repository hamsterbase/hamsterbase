import { AnnotationSummary } from '@/library/view/modules/AnnotationSummary/AnnotationSummary';
import { libraryStyles } from '@/library/view/shared/styles/libraryStyles';

/** 全局批注汇总页：沿用工作台主圆角面板承载跨网页批注流。 */
export function AnnotationsPage() {
  return (
    <main className={libraryStyles.Root}>
      <div className={libraryStyles.Body}>
        <AnnotationSummary />
      </div>
    </main>
  );
}
