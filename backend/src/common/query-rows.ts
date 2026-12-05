/**
 * Safely extracts rows from TypeORM raw query results across PostgreSQL drivers.
 * In TypeORM, DML queries (UPDATE/INSERT/DELETE ... RETURNING) return [rows, rowCount],
 * while SELECT returns the rows themselves.
 */
export function extractQueryRows<T = any>(result: any): T[] {
  if (!result) return [];
  if (Array.isArray(result)) {
    if (Array.isArray(result[0])) {
      return result[0] as T[];
    }
    if (
      result.length > 0 &&
      typeof result[0] === 'object' &&
      result[0] !== null
    ) {
      return result.filter(
        (item) =>
          typeof item === 'object' && item !== null && !Array.isArray(item),
      ) as T[];
    }
  }
  return [];
}
