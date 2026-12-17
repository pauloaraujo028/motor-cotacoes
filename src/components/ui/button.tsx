import type { ButtonHTMLAttributes } from "react";

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "outline" | "ghost" | "danger";
  size?: "default" | "sm" | "icon";
};

const variants = {
  primary: "bg-brand text-white hover:bg-teal-700 focus-visible:ring-brand",
  secondary: "bg-slate-100 text-slate-800 hover:bg-slate-200 focus-visible:ring-slate-400",
  outline: "border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus-visible:ring-brand",
  ghost: "text-slate-600 hover:bg-slate-100 focus-visible:ring-brand",
  danger: "bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500",
};

export function Button({ variant = "primary", size = "default", className = "", ...props }: ButtonProps) {
  const dimensions = size === "icon" ? "size-10 p-0" : size === "sm" ? "h-9 px-3 text-sm" : "h-11 px-4";
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-55 ${variants[variant]} ${dimensions} ${className}`}
      {...props}
    />
  );
}
