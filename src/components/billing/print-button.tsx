"use client";

import { Printer } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={buttonClass("primary", "md")}>
      <Printer size={18} aria-hidden /> พิมพ์ / บันทึกเป็น PDF
    </button>
  );
}
