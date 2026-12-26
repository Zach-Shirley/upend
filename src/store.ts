// Browser storage that never throws. When a browser blocks it, or it is full, values last until the page closes.
const memory = new Map<string, string>();
export function readStore(key: string): string | null {
  if (memory.has(key)) return memory.get(key)!;
  try { return localStorage.getItem(key); } catch { return null; }
}
export function writeStore(key: string, value: string) {
  try { localStorage.setItem(key, value); memory.delete(key); } catch { memory.set(key, value); }
}
