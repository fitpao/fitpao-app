import { ButtonLink } from "@/components/ui/button";
import { Wordmark } from "@/components/brand";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col items-start justify-center gap-3 px-4">
      <Wordmark height={30} className="mb-4" />
      <h1 className="text-2xl font-semibold">ไม่พบหน้านี้</h1>
      <p className="text-muted">ลิงก์อาจหมดอายุ หรือคุณไม่มีสิทธิ์เข้าถึงข้อมูลนี้</p>
      <ButtonLink href="/">กลับหน้าแรก</ButtonLink>
    </main>
  );
}
