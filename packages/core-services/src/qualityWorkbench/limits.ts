let runtimeMaxItems = 200;

/** Configure the runtime cap used by every rendered list and detail record. */
export function configureMaxItems(value: number | undefined): void {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    runtimeMaxItems = Math.floor(value);
  }
}

/** Apply the runtime cap to a built-in list limit. */
export function limitItems(builtInLimit: number): number {
  return Math.min(builtInLimit, runtimeMaxItems);
}

export function currentMaxItems(): number {
  return runtimeMaxItems;
}