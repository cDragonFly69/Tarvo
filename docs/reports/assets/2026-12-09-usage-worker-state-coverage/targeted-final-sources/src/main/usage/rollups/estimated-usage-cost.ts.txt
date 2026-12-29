/** A known zero contributes to the subtotal even when other rows have no price. */
export function addCost(left: number | null | undefined, right: number | null): number | null {
  return right === null ? (left ?? null) : (left ?? 0) + right
}
