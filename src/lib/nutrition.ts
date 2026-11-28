export interface Macros {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

const n = (v: number | string | null | undefined) => {
  const x = typeof v === "string" ? parseFloat(v) : v;
  return Number.isFinite(x) ? (x as number) : 0;
};

/** แคลอรีจาก macros: โปรตีน 4, คาร์บ 4, ไขมัน 9 kcal/g */
export function caloriesFromMacros(protein: number | string | null, carbs: number | string | null, fat: number | string | null) {
  return Math.round(n(protein) * 4 + n(carbs) * 4 + n(fat) * 9);
}

export function sumMacros(
  items: { calories?: number | string | null; protein_g?: number | string | null; carbs_g?: number | string | null; fat_g?: number | string | null }[],
): Macros {
  return items.reduce<Macros>(
    (acc, m) => ({
      calories: acc.calories + n(m.calories),
      protein_g: acc.protein_g + n(m.protein_g),
      carbs_g: acc.carbs_g + n(m.carbs_g),
      fat_g: acc.fat_g + n(m.fat_g),
    }),
    { calories: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  );
}

export const round1 = (v: number) => Math.round(v * 10) / 10;
