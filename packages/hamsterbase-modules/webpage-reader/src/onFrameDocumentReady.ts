/** 正文 DOM 可用时绑定，不等待快照中的外链图片加载。ref 解绑时停止等待。 */
export function onFrameDocumentReady(
  frame: HTMLIFrameElement,
  documentUrl: string,
  attach: (doc: Document) => void | (() => void),
) {
  let detach: void | (() => void);
  const check = () => {
    const doc = frame.contentDocument;
    if (doc?.URL === documentUrl && doc.readyState !== 'loading') {
      detach = attach(doc);
    } else {
      tick = requestAnimationFrame(check);
    }
  };
  let tick = requestAnimationFrame(check);
  return () => {
    cancelAnimationFrame(tick);
    detach?.();
  };
}
