import { isSearchMark } from './session-marks.js';
import type { BookAnnotation } from '../types.js';
import type { IndexedShard } from '../core/adapter.js';
import { rejoinSource, splitSource } from './chinese.js';
import { domPoint, elementOf, pointAt } from './selection.js';
import type { Section } from './section.js';

type Part = { start: number; end: number; annotation: BookAnnotation };

// Prefer the shortest quote, then the last painted annotation.
export function preferred(
  current: BookAnnotation | undefined,
  next: BookAnnotation
) {
  if (current && isSearchMark(current) !== isSearchMark(next))
    return isSearchMark(current) ? next : current;
  return !current || next.text.length <= current.text.length ? next : current;
}

// Script-disabled WebKit exposes :active but no pointer coordinates. A caret
// cannot distinguish the two sides of a character boundary. Give each distinct
// annotated interval a selectable inline target, once per mounted section.
export function prepareTargets(
  prepared: WeakSet<Section>,
  mounted: ReadonlyMap<string, Section>,
  shards: readonly IndexedShard[],
  doc: Document
) {
  const fresh = new Set<Section>();
  for (const section of mounted.values()) {
    if (!prepared.has(section)) fresh.add(section);
  }
  if (!fresh.size) return;

  // Moving text into or out of a span can collapse a native selection. Save
  // both endpoints in source coordinates, including the drag direction.
  const sel = doc.getSelection()!;
  function endpoint(node: Node | null, offset: number) {
    if (!node || sel.isCollapsed) return;
    const section = elementOf(node)?.closest<HTMLElement>('[data-shard]');
    const at = section && pointAt(node, offset, shards);
    if (section && at) return () => domPoint(section, at);
  }
  const anchor = endpoint(sel.anchorNode, sel.anchorOffset);
  const focus = endpoint(sel.focusNode, sel.focusOffset);
  for (const { el, textRoot } of fresh) {
    const parents = new Set<Element>();
    const root = textRoot ?? el;
    for (const span of root.querySelectorAll('[data-annotation-target]')) {
      parents.add(span.parentElement!);
      span.replaceWith(...span.childNodes);
    }
    for (const parent of parents) rejoinSource(parent);
  }

  const ranges = new Map<Text, Part[]>();
  return {
    fresh,
    add(range: Range, annotation: BookAnnotation) {
      const node = range.startContainer as Text;
      if (node.parentElement?.closest('a')) return;
      const parts = ranges.get(node) ?? [];
      parts.push({
        start: range.startOffset,
        end: range.endOffset,
        annotation,
      });
      ranges.set(node, parts);
    },
    apply() {
      for (const [node, parts] of ranges) wrap(node, parts);
      for (const section of fresh) prepared.add(section);
      const a = anchor?.(),
        b = focus?.();
      if (a && b) sel.setBaseAndExtent(a.node, a.index, b.node, b.index);
    },
  };
}

function wrap(node: Text, parts: Part[]) {
  const cuts = new Set<number>();
  for (const { start, end } of parts) {
    cuts.add(start);
    cuts.add(end);
  }
  // Split from the end so earlier offsets stay valid.
  const offsets = [...cuts].sort((a, b) => b - a);
  for (let i = 1; i < offsets.length; i++) {
    const start = offsets[i],
      end = offsets[i - 1];
    let hit: BookAnnotation | undefined;
    for (const part of parts) {
      if (part.start > start || part.end < end) continue;
      hit = preferred(hit, part.annotation);
    }
    if (!hit) continue;
    if (end < node.length) splitSource(node, end);
    const text = start ? splitSource(node, start) : node;
    const span = node.ownerDocument.createElement('span');
    span.dataset.annotationTarget = hit.id;
    // Make taps activate the frame without adding a tab stop per fragment.
    span.tabIndex = -1;
    text.before(span);
    span.append(text);
  }
}
