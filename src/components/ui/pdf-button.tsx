"use client";

import { useState } from "react";
import { FileDown } from "lucide-react";
import { buttonClass } from "@/components/ui/button";

/**
 * Download a part of the page as an A4 PDF (README 6.71): receipts, tax invoices and filled-in forms, for the trainer
 * and the client. The browser draws it (Thai text and signatures as on screen) at a fixed width, then it's cut into
 * A4 pages. The libraries load only when the button is pressed. If anything fails, printing is offered instead.
 */
export function PdfButton({ target, filename, variant = "secondary" }: { target: string; filename: string; variant?: "primary" | "secondary" }) {
  const [busy, setBusy] = useState(false);
  async function go() {
    const el = document.getElementById(target);
    if (!el) return;
    setBusy(true);
    try {
      const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);
      const canvas = await html2canvas(el, {
        scale: 2, backgroundColor: "#ffffff", windowWidth: 1100,
        ignoreElements: (n) => n.classList?.contains("print:hidden") || n.classList?.contains("no-print"),
        onclone: (doc) => { const c = doc.getElementById(target); if (c) Object.assign(c.style, { width: "760px", maxWidth: "760px", boxShadow: "none" }); },
      });
      const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
      const margin = 10, w = 210 - 2 * margin, pxPerMm = canvas.width / w, pageH = Math.floor((297 - 2 * margin) * pxPerMm);
      for (let y = 0, first = true; y < canvas.height; y += pageH, first = false) {
        const h = Math.min(pageH, canvas.height - y);
        const part = document.createElement("canvas");
        part.width = canvas.width; part.height = h;
        part.getContext("2d")!.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
        if (!first) pdf.addPage();
        pdf.addImage(part.toDataURL("image/jpeg", 0.92), "JPEG", margin, margin, w, h / pxPerMm);
      }
      pdf.save(filename.replace(/[\\/:*?"<>|]/g, "-"));
    } catch {
      window.print();
    } finally {
      setBusy(false);
    }
  }
  return (
    <button type="button" onClick={go} disabled={busy} className={buttonClass(variant, "sm", "print:hidden")}>
      <FileDown size={16} aria-hidden /> {busy ? "กำลังทำ PDF…" : "ดาวน์โหลด PDF"}
    </button>
  );
}
