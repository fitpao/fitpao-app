"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { deleteFormCheck } from "@/actions/form-checks";
import { Button } from "@/components/ui/button";

export function DeleteFormCheck({ id }: { id: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() => {
        if (!confirm("ลบคลิปนี้? โค้ชจะไม่เห็นคลิปนี้อีก")) return;
        start(async () => {
          const res = await deleteFormCheck(id);
          if (res.ok) router.push("/client/form-check");
        });
      }}
    >
      <Trash2 size={16} /> ลบคลิป
    </Button>
  );
}
