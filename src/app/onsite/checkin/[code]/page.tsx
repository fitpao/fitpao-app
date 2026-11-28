import { requireRole } from "@/lib/auth";
import { cleanCode } from "@/lib/gym";
import { confirmCheckin } from "@/actions/onsite";
import { Logo } from "@/components/brand";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "เช็คอินเทรน" };

/** opened by scanning the trainer's QR with the phone camera: one tap confirms the client is here */
export default async function CheckinPage({ params }: { params: Promise<{ code: string }> }) {
  await requireRole("client");
  const { code } = await params;
  const c = cleanCode(code);
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-5 px-4 py-8 text-center">
      <Logo href="/client" />
      <h1 className="text-2xl font-semibold">เริ่มเทรนกับเทรนเนอร์ของคุณ</h1>
      <p className="text-[15px] text-muted">กดยืนยันเมื่ออยู่กับเทรนเนอร์ที่ยิมแล้ว ครั้งนี้จะนับเป็น 1 ครั้งของแพ็ก</p>
      {c ? (
        <form action={confirmCheckin}><input type="hidden" name="code" value={c} /><SubmitButton size="lg" className="w-full">ยืนยันเช็คอิน</SubmitButton></form>
      ) : (
        <p className="rounded-md bg-red-soft px-3 py-2 text-red">QR ไม่ถูกต้อง ให้เทรนเนอร์เปิด QR ใหม่</p>
      )}
    </main>
  );
}
