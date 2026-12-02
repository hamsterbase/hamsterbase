// Native shadow roots remain attached after their contents have been moved.
const expandedRoots = new WeakSet<ShadowRoot>();
const htmlNamespace = 'http://www.w3.org/1999/xhtml';

function isHtml(element: Element, name: string): boolean {
  return element.namespaceURI === htmlNamespace && element.localName === name;
}

function shadowTemplate(element: Element): element is HTMLTemplateElement {
  if (!isHtml(element, 'template')) return false;
  const mode =
    element.getAttribute('shadowrootmode') ??
    element.getAttribute('shadowmode');
  return mode?.toLowerCase() === 'open' || mode?.toLowerCase() === 'closed';
}

/**
 * Destructively builds an extraction tree on an owned DOM, not a live page.
 * Keeps hosts, resolves slots and recursively exposes serialized/native shadow
 * contents to ordinary DOM queries. Ordinary templates stay inert.
 */
export function expandShadowDom(
  root: Element | Document | DocumentFragment
): void {
  const visit = (element: Element): void => {
    if (isHtml(element, 'template')) return;
    const native = element.shadowRoot;
    const template = Array.from(element.children).find(shadowTemplate);
    const shadow =
      native && !expandedRoots.has(native)
        ? native
        : !native
        ? template?.content
        : undefined;
    if (shadow) {
      const light = Array.from(element.childNodes).filter(
        (node) =>
          node !== template && (node.nodeType === 1 || node.nodeType === 3)
      );
      const slots = Array.from(shadow.querySelectorAll('slot')).filter((slot) =>
        isHtml(slot, 'slot')
      );
      // Capture every assignment before moving nodes (native assignments are live).
      const assignments = new Map<Element, Node[]>();
      const names = new Set<string>();
      for (const slot of slots) {
        const name = slot.getAttribute('name') ?? '';
        assignments.set(
          slot,
          native
            ? Array.from((slot as HTMLSlotElement).assignedNodes())
            : names.has(name)
            ? []
            : light.filter(
                (node) =>
                  (node.nodeType === 1
                    ? (node as Element).getAttribute('slot') ?? ''
                    : '') === name
              )
        );
        names.add(name);
      }
      // Inner fallback slots must be resolved before an outer slot is unwrapped.
      for (const slot of slots.reverse()) {
        const assigned = assignments.get(slot)!;
        slot.replaceWith(
          ...(assigned.length ? assigned : Array.from(slot.childNodes))
        );
      }
      element.replaceChildren(...Array.from(shadow.childNodes));
      if (native) expandedRoots.add(native);
    }
    for (const child of Array.from(element.children)) visit(child);
  };
  if (root.nodeType === 1) visit(root as Element);
  else for (const child of Array.from(root.children)) visit(child);
}
