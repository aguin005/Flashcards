import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '../../lib/utils';

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'ghost'
  | 'danger'
  | 'success'
  | 'outline'
  | 'learning'
  | 'known';
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon' | 'icon-sm';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-600 text-white shadow-tinted shadow-brand-600/40 hover:bg-brand-700 active:bg-brand-800 disabled:bg-brand-600/50 disabled:shadow-none dark:disabled:bg-brand-600/40',
  secondary:
    'bg-white text-slate-800 border border-slate-200 shadow-sm hover:bg-slate-50 hover:border-slate-300 active:bg-slate-100 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-700 dark:hover:bg-slate-700 dark:active:bg-slate-700',
  outline:
    'border border-brand-200 text-brand-700 hover:bg-brand-50 active:bg-brand-100 dark:border-brand-800 dark:text-brand-300 dark:hover:bg-brand-950 dark:active:bg-brand-900',
  ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white dark:active:bg-slate-800',
  danger: 'bg-danger-600 text-white shadow-tinted shadow-danger-600/40 hover:bg-danger-700 active:bg-danger-800 disabled:bg-danger-600/50 disabled:shadow-none',
  // 700, not 600: white text on success-600 is only 3.8:1.
  success: 'bg-success-700 text-white shadow-tinted shadow-success-700/40 hover:bg-success-800 active:bg-success-900 disabled:bg-success-700/50 disabled:shadow-none',
  learning:
    'border border-warning-300 bg-white text-warning-800 shadow-sm hover:bg-warning-50 active:bg-warning-100 dark:border-warning-700 dark:bg-slate-900 dark:text-warning-200 dark:hover:bg-warning-500/10 dark:active:bg-warning-500/20',
  known:
    'border border-success-300 bg-white text-success-800 shadow-sm hover:bg-success-50 active:bg-success-100 dark:border-success-700 dark:bg-slate-900 dark:text-success-200 dark:hover:bg-success-500/10 dark:active:bg-success-500/20',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-10 px-3 text-sm gap-1.5 rounded-lg sm:h-8',
  md: 'h-10 px-4 text-sm gap-2 rounded-xl',
  lg: 'h-12 px-5 text-base gap-2 rounded-xl',
  icon: 'h-10 w-10 rounded-xl',
  'icon-sm': 'h-10 w-10 rounded-lg sm:h-8 sm:w-8',
};

export function buttonClass(variant: ButtonVariant = 'primary', size: ButtonSize = 'md', extra?: string): string {
  return cn(
    'inline-flex shrink-0 items-center justify-center font-medium whitespace-nowrap press select-none disabled:cursor-not-allowed disabled:opacity-60',
    VARIANTS[variant],
    SIZES[size],
    extra,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading,
  icon,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} disabled={disabled || loading} {...rest}>
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : icon}
      {children}
    </button>
  );
}
