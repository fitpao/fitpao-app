import type { ComponentProps, ReactNode } from "react";

const control =
  "min-w-0 rounded-md border border-line bg-surface px-3 text-[15px] text-ink placeholder:text-muted/70 focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20";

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
  return <input className={`${control} ${width(className)} h-10 ${className}`} {...props} />;
}

export function Textarea({ className = "", ...props }: ComponentProps<"textarea">) {
  return <textarea className={`${control} ${width(className)} min-h-20 py-2 ${className}`} {...props} />;
}

export function Select({ className = "", ...props }: ComponentProps<"select">) {
  return <select className={`${control} ${width(className)} h-10 ${className}`} {...props} />;
}

export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-md bg-red-soft px-3 py-2 text-sm text-red">
      {message}
    </p>
  );
}
