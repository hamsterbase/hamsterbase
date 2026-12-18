/** Keep one native line box across a storage boundary while each text node
 * remains inside its original shard for selections, search, and annotations. */
export function joinParagraphs(left: HTMLElement, right: HTMLElement) {
  const continuation = right.querySelector<HTMLElement>('p[data-hb-continued]');
  if (!continuation || right.querySelector('p') !== continuation) return;
  const paragraphs = left.querySelectorAll('p');
  const previous = paragraphs[paragraphs.length - 1];
  if (!previous) return;
  const tail = left.ownerDocument.createRange();
  tail.selectNodeContents(left);
  tail.setStartAfter(previous);
  if (tail.toString().trim()) return;
  previous.dataset.joinEnd = '';
  continuation.dataset.joinStart = '';
  for (const p of [previous, continuation]) {
    for (
      let wrapper = p.parentElement;
      wrapper;
      wrapper = wrapper.parentElement
    ) {
      if (wrapper.hasAttribute('data-shard')) {
        wrapper.dataset.joinWrapper = '';
        break;
      }
      if (['DIV', 'SECTION', 'ARTICLE', 'MAIN'].includes(wrapper.tagName))
        wrapper.dataset.joinWrapper = '';
    }
  }
}
export function clearJoins(el: HTMLElement) {
  delete el.dataset.joinWrapper;
  for (const n of el.querySelectorAll<HTMLElement>(
    '[data-join-start],[data-join-end],[data-join-wrapper]'
  )) {
    delete n.dataset.joinStart;
    delete n.dataset.joinEnd;
    delete n.dataset.joinWrapper;
  }
}
export function sectionBounds(el: HTMLElement) {
  if (!el.hasAttribute('data-join-wrapper')) return el.getBoundingClientRect();
  const range = el.ownerDocument.createRange();
  range.selectNodeContents(el);
  return range.getBoundingClientRect();
}
