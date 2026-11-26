/**
 * Small shared building blocks. Shape encodes hierarchy: controls are 6 px round, grouped lists
 * 10 px; nothing has a shadow. Every control is at least 44 px tall.
 */
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { AlertIcon } from './icons';

type ButtonKind = 'primary' | 'quiet' | 'subtle' | 'danger';

const BUTTON: Record<ButtonKind, string> = {
  primary: 'bg-iron text-on-iron font-semibold px-4',
  quiet: 'text-plate-blue font-semibold px-2',
  /** For secondary actions that shouldn't draw the eye. */
  subtle: 'text-iron-2 underline underline-offset-4 px-2',
  danger: 'bg-plate-red text-surface font-semibold px-4',
};

export function Button({
  kind = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: ButtonKind; ref?: Ref<HTMLButtonElement> }) {
  return (
    <button
      type="button"
      {...props}
      className={`min-h-11 rounded-md text-body disabled:opacity-60 ${BUTTON[kind]} ${className}`}
    />
  );
}

/** A page: one heading and its content, in the single 640 px column. */
export function Page({
  title,
  actions,
  children,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full max-w-160 px-4 pt-6 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-x-4">
        <h1 className="text-title font-semibold">{title}</h1>
        {actions}
      </div>
      <div className="mt-6 flex flex-col gap-10">{children}</div>
    </div>
  );
}

/** A message that needs attention, always with an icon so it doesn't rely on colour. */
export function Problem({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-plate-red">
      <AlertIcon className="mt-1 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}
