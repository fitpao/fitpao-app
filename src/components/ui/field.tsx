import type { ComponentProps, ReactNode } from "react";

// 6.62: 44px tall, 14px corners, a border you can see, a purple focus ring; invalid fields turn red (aria-invalid)
const control =
  "min-w-0 rounded-[14px] border border-line bg-surface px-3.5 text-[16px] text-ink shadow-[inset_0_1px_2px_rgba(50,21,116,0.04)] transition-[border-color,box-shadow] placeholder:text-muted/70 hover:border-[#cfc5e8] focus:border-brand focus:outline-none focus:ring-4 focus:ring-brand/15 aria-[invalid=true]:border-red aria-[invalid=true]:ring-red/15 disabled:bg-surface-2 disabled:text-muted";

// ใส่ w-full ให้อัตโนมัติ เว้นแต่ผู้เรียกกำหนดความกว้างเอง (w-36, w-auto ฯลฯ) — กัน class ชนกัน
const width = (className: string) => (/(^|\s)w-/.test(className) ? "" : "w-full");

export function Label({ children, hint, className = "", ...props }: ComponentProps<"label"> & { hint?: ReactNode }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 text-sm font-medium text-ink ${className}`} {...props}>
      {children}
      {hint && <span className="text-xs font-normal text-muted">{hint}</span>}
    </label>
  );
}

export function Input({ className = "", ...props }: ComponentProps<"input">) {
  return <input className={`${control} ${width(className)} h-11 ${className}`} {...props} />;
}

export function Textarea({ className = "", ...props }: ComponentProps<"textarea">) {
  return <textarea className={`${control} ${width(className)} min-h-24 py-2.5 ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return <select className={`${control} ${width(className)} h-11 ${className}`} {...props} />;
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-[16px] border border-red/20 bg-red-soft px-3.5 py-2.5 text-sm text-red">
      {message}
    </p>
  );
}
