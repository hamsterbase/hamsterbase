const unmatched = () => ({ kind: 'unmatched' });
const dropped = () => ({ kind: 'dropped' });
const converted = (...nodes) => ({
  kind: 'converted',
  nodes,
});

export { converted, dropped, unmatched };
