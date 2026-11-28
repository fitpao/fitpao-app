"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/report-client";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => reportClientError(error), [error]);
  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-start justify-center gap-4 px-4 py-10">
      <h1 className="text-xl font-semibold">มีบางอย่างผิดพลาด</h1>
      <p className="text-[15px] text-muted">ระบบบันทึกปัญหานี้ไว้แล้ว ลองใหม่อีกครั้ง ถ้ายังไม่ได้ แจ้งทีมงานทางแชทหรืออีเมล</p>
      <div className="flex gap-2">
        <button type="button" onClick={() => retry()} className="h-10 rounded-full bg-brand-fill px-5 text-[15px] font-semibold text-on-brand">ลองใหม่</button>
        <a href="/" className="inline-flex h-10 items-center rounded-full border border-line px-5 text-[15px] font-semibold">หน้าแรก</a>
      </div>
    </main>
  );
}
