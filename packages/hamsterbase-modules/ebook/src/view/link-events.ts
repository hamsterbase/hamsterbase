// WebKit can suppress click listeners in script-disabled frames. Native
// summaries still activate links on click or keyboard input, even in a
// shadow tree. Keep these separate from illustration presses in the port.
export function prepareWebKitLinks(
  doc: Document,
  activate: (link: HTMLElement) => void,
  signal: AbortSignal
) {
  const links = new WeakMap<Node, HTMLElement>();
  const observer = new MutationObserver((records) => {
    for (const { target } of records) {
      const details = target as HTMLDetailsElement;
      if (!details.open) continue;
      details.open = false;
      const link = links.get(details);
      if (link?.isConnected) activate(link);
    }
  });
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  return (root: HTMLElement) => {
    if (signal.aborted) return;
    for (const link of root.querySelectorAll<HTMLElement>(
      'a[data-hb-ext],a[data-hb-href],a[data-link]'
    )) {
      const details = doc.createElement('details');
      const summary = doc.createElement('summary');
      details.style.display = summary.style.display = 'contents';
      summary.setAttribute('role', 'link');
      link.replaceWith(details);
      details.append(summary);
      summary.append(link);
      links.set(details, link);
      observer.observe(details, { attributeFilter: ['open'] });
    }
  };
}
