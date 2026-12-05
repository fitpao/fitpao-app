import Link from "next/link";
import type { ComponentProps } from "react";

/** primary = Electric Purple; key = the screen's one key action in Energy Lime (README 6.62) */
type Variant = "primary" | "key" | "secondary" | "ghost" | "danger" | "success";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-semibold transition-colors disabled:opacity-50 disabled:pointer-events-none select-none";
const variants: Record<Variant, string> = {
  primary: "btn-primary",
  key: "btn-3d",
  secondary: "bg-surface text-brand-ink border border-[#cfc3ee] hover:bg-surface-2",
  ghost: "text-ink hover:bg-surface-2",
  danger: "bg-red text-on-accent hover:brightness-110",
  success: "bg-green text-on-accent hover:brightness-110",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3.5 text-sm",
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
