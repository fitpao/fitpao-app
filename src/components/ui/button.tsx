import Link from "next/link";
import type { ComponentProps } from "react";

// primary = purple (white label) · key = lime, the one most important action on a screen (Midnight label, FitPao 6.62)
type Variant = "primary" | "key" | "secondary" | "ghost" | "danger" | "success";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none select-none";
const variants: Record<Variant, string> = {
  primary: "btn-3d",
  key: "btn-key",
  secondary: "bg-surface text-ink border border-line hover:border-brand/40 hover:bg-surface-2",
  ghost: "text-ink hover:bg-surface-2",
  danger: "bg-red text-on-accent hover:brightness-110",
  success: "bg-green text-on-accent hover:brightness-110",
};
// heights: 36 / 44 / 52 px — md and lg meet the 44 px touch target; sm is for dense rows and tables
const sizes: Record<Size, string> = {
  sm: "h-9 px-3.5 text-sm",
  md: "h-11 px-5 text-[15px]",
  lg: "h-[52px] px-6 text-base",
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
