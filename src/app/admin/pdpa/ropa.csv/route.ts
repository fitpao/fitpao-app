import { requireAdmin } from "@/lib/admin";
import { business } from "@/lib/business";
import { ropaCsv } from "@/lib/pdpa";
import { todayISO } from "@/lib/dates";

/** ROPA as a CSV that opens in Excel with Thai text intact (BOM) */
export async function GET() {
  await requireAdmin();
  return new Response(ropaCsv(business().name), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="fitpao-ropa-${todayISO()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
