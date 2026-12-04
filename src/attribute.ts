export function positiveInteger(element: Element, name: string): number | null {
  const value = element.getAttribute(name)?.trim() ?? "";
  if (!/^\d+$/u.test(value)) {
    return null;
  }
  const count = Number.parseInt(value, 10);
  return count >= 1 ? count : null;
}
