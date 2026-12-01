import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

type Variant = "primary" | "secondary" | "danger" | "ghost";

interface ButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> {
  variant?: Variant;
  href?: string;
  fullWidth?: boolean;
  small?: boolean;
  children: ReactNode;
}

const styles: Record<Variant, string> = {
  primary: "bg-brand-600 text-white hover:bg-brand-700",
  secondary: "bg-white text-brand-700 border border-brand-200 hover:bg-brand-50",
  danger: "bg-berry text-white hover:bg-[#b93f4b]",
  ghost: "text-brand-700 hover:bg-brand-100",
};

export default function Button({ variant = "primary", href, fullWidth, small, children, ...rest }: ButtonProps) {
  const cls = `inline-flex items-center justify-center rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${small ? "px-3 py-1.5 text-xs" : "px-4 py-2.5 text-sm"} ${styles[variant]} ${fullWidth ? "w-full" : ""}`;
  
  if (href) 
    return <Link href={href} className={cls}>{children}</Link>;
  
  return <button className={cls} {...rest}>{children}</button>;
}
