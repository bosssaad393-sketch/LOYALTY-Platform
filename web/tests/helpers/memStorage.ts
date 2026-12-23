/** A stand-in for localStorage. `all()` = everything in it, to look for what must not be there. */
export function memStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    all: () => JSON.stringify([...m]),
  };
}
