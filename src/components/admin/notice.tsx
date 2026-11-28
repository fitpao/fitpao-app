/** One-line result of the last admin action (?ok= / ?error= set by actions/admin.ts) */
export function AdminNotice({ ok, error }: { ok?: string; error?: string }) {
  if (!ok && !error) return null;
  return (
    <p role={error ? "alert" : "status"} className={`rounded-[10px] px-4 py-2.5 text-[15px] ${error ? "bg-red-soft text-red" : "bg-green-soft text-green"}`}>
      {error ?? ok}
    </p>
  );
}
