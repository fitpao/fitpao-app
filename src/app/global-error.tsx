"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/report-client";

// replaces the root layout when it fails, so it brings its own <html>, <body> and plain styles
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => reportClientError(error), [error]);
  return (
    <html lang="th">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f8f7fc", color: "#17172b" }}>
        <title>เกิดข้อผิดพลาด | ฟิตเป้า</title>
        <main style={{ maxWidth: 420, margin: "0 auto", padding: "64px 16px" }}>
          <h1 style={{ fontSize: 22 }}>เปิดหน้านี้ไม่สำเร็จ</h1>
          <p style={{ color: "#625d78", lineHeight: 1.6 }}>ระบบบันทึกปัญหานี้ไว้แล้ว ลองใหม่อีกครั้ง ถ้ายังไม่ได้ แจ้งทีมงาน</p>
          <button type="button" onClick={() => retry()} style={{ height: 40, padding: "0 20px", borderRadius: 999, border: 0, background: "#7047eb", color: "#fff", fontWeight: 700 }}>ลองใหม่</button>
        </main>
      </body>
    </html>
  );
}
