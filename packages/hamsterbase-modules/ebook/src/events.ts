export function events<T>() {
  const set = new Set<(v: T) => void>();
  return {
    get size() {
      return set.size;
    },
    on(fn: (v: T) => void) {
      const listener = (value: T) => fn(value);
      set.add(listener);
      return {
        dispose() {
          set.delete(listener);
        },
      };
    },
    emit(v: T) {
      const snapshot = [...set];
      for (const fn of snapshot)
        if (set.has(fn)) {
          try {
            fn(v);
          } catch (error) {
            console.error(error);
          }
        }
    },
    clear() {
      set.clear();
    },
  };
}
