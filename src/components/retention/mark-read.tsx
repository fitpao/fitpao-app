"use client";

import { useEffect } from "react";
import { markReportRead } from "@/actions/reports";

/** Marks the report read once the client has opened it (no side effects during server render) */
export function MarkRead({ reportId }: { reportId: string }) {
  useEffect(() => {
    void markReportRead(reportId);
  }, [reportId]);
  return null;
}
