import Link from "next/link";
import type { ComponentProps } from "react";

/** key = Energy Lime with a Midnight label: the one key call to action of a screen (sign in, get started) — 6.62 */
type Variant = "primary" | "key" | "secondary" | "ghost" | "danger" | "success";
type Size = "sm" | "md" | "lg";

// relative + ::after: a small button still has a 44px tall place to tap (WCAG 2.5.8 / handoff touch target)
const base =
  "relative inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-[background-color,filter,transform] active:translate-y-px disabled:opacity-50 disabled:pointer-events-none select-none after:absolute after:inset-x-0 after:-inset-y-1.5 after:content-['']";
const variants: Record<Variant, string> = {
  primary: "btn-3d",
  key: "btn-key",
  secondary: "bg-surface text-ink border border-line shadow-[0_1px_2px_rgba(50,21,116,0.05)] hover:border-brand/40 hover:bg-surface-2",
  ghost: "text-ink hover:bg-surface-2",
  danger: "bg-red text-on-accent hover:brightness-110",
  success: "bg-green text-on-accent hover:brightness-110",
};
const sizes: Record<Size, string> = {
  sm: "h-9 px-4 text-sm",
  md: "h-11 px-5 text-[15px]",
  lg: "h-12 px-6 text-base",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", extra = "") {
  return `${base} ${variants[variant]} ${sizes[size]} ${extra}`;
}

export function Button({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({
  variant = "primary",
  size = "md",
  className = "",
  ...props
}: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}
