import { NextResponse, type NextRequest } from "next/server";
import { audit, requireAdmin } from "@/lib/admin";

/**
 * Open one of a trainer's private documents (kyc-docs), or a client's doctor's note sent with a pack request
 * (medical-docs, README 6.35): admins only, every look written to the audit log (PDPA), then a redirect to a link
 * that works for one minute. Nothing is cached and the link is not passed on.
 */
const PATH = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/[A-Za-z0-9._-]+$/i;
const KINDS = ["cert", "photo", "id_card", "selfie", "book", "evidence", "medical"];

export async function GET(req: NextRequest) {
  const { admin, db } = await requireAdmin();
  const p = req.nextUrl.searchParams.get("p") ?? "";
  const kind = req.nextUrl.searchParams.get("k") ?? "";
  const m = PATH.exec(p);
  const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
  if (!m || p.includes("..") || !KINDS.includes(kind)) return new NextResponse("ไม่พบไฟล์", { status: 404, headers });
  const medical = kind === "medical";
  // a doctor's note is opened only while it belongs to a pack request (not any file in the client's health folder)
  if (medical) {
    const { count } = await db.from("pack_requests").select("id", { count: "exact", head: true }).eq("client_id", m[1]).contains("files", [{ path: p }]);
    if (!count) return new NextResponse("ไม่พบไฟล์", { status: 404, headers });
  }
  const { data } = await db.storage.from(medical ? "medical-docs" : "kyc-docs").createSignedUrl(p, 60);
  if (!data?.signedUrl) return new NextResponse(medical ? "ไม่พบไฟล์ (ลูกค้าอาจลบไปแล้ว)" : "ไม่พบไฟล์ (ไฟล์บัตร เซลฟี่ และสมุดบัญชีถูกลบหลังตรวจเสร็จ)", { status: 404, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  await audit(db, admin.id, medical ? "view_medical_doc" : "view_kyc_doc", "user", m[1], { kind, file: p.slice(37) });
  return NextResponse.redirect(data.signedUrl, { status: 303, headers });
}
