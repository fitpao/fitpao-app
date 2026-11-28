/** PostgREST คืนความสัมพันธ์ 1–1 เป็น object แต่บางกรณีเป็น array — ทำให้เป็นแบบเดียวกัน */
export function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
