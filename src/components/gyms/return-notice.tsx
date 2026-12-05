/** after the gateway: what happened to the payment (the page already asked the gateway if the webhook was late) */
export function ReturnNotice({ status, waiting, done = "ชำระเงินสำเร็จ บัตรพร้อมใช้ที่เคาน์เตอร์" }: { status?: string; waiting: boolean; done?: string }) {
  if (status === "success")
    return <p role="status" className={`rounded-[10px] px-4 py-2.5 text-[15px] ${waiting ? "bg-yellow-soft" : "bg-green-soft text-green"}`}>{waiting ? "กำลังยืนยันการชำระเงิน รีเฟรชหน้านี้อีกครั้งในอีกสักครู่" : done}</p>;
  if (status === "canceled") return <p role="status" className="rounded-[10px] bg-surface-2 px-4 py-2.5 text-[15px]">ยกเลิกการชำระเงินแล้ว ยังไม่มีการตัดเงิน</p>;
  return null;
}
