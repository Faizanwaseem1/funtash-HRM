/** Product identity for stock grouping: category + name + brand + model (per company). */

export function normPart(v: unknown) {
  return String(v ?? '').trim().toLowerCase();
}

export function productKeyOf(p: {
  categoryId?: number | null;
  name: string;
  brand?: string | null;
  model?: string | null;
}) {
  return [
    p.categoryId == null ? '0' : String(Number(p.categoryId)),
    normPart(p.name),
    normPart(p.brand),
    normPart(p.model),
  ].join('|');
}

export function parseProductKey(key: string): {
  categoryId: number | null;
  name: string;
  brand: string;
  model: string;
} | null {
  const parts = String(key || '').split('|');
  if (parts.length !== 4) return null;
  const cat = Number(parts[0]);
  if (!Number.isInteger(cat) || cat < 0) return null;
  return {
    categoryId: cat === 0 ? null : cat,
    name: parts[1],
    brand: parts[2],
    model: parts[3],
  };
}

/** SQL match for a product key against inventory_items alias `i`. */
export function productMatchSql(alias = 'i') {
  return `(COALESCE(${alias}.category_id, 0) = ?
      AND lower(trim(${alias}.name)) = ?
      AND lower(trim(COALESCE(${alias}.brand, ''))) = ?
      AND lower(trim(COALESCE(${alias}.model, ''))) = ?)`;
}
