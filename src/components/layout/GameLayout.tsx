import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { ReloadBanner } from './BankrollHeader';

/** Center stage (flex-1) plus the bottom control dock in the thumb zone (docs/DESIGN_SYSTEM.md §3). */
export function GameLayout({ stage, dock }: { stage: ReactNode; dock: ReactNode }) {
  return (
    <>
      <main className="touch-surface flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden px-4">
        {stage}
        <ReloadBanner />
      </main>
      <footer className="app-footer-nav touch-surface shrink-0 space-y-2 border-t border-border-subtle bg-surface pt-3">
        {dock}
      </footer>
    </>
  );
}

type Tone = 'primary' | 'secondary' | 'neutral';

const TONES: Record<Tone, string> = {
  primary: 'bg-accent-primary text-canvas',
  secondary: 'bg-accent-secondary text-text-primary',
  neutral: 'bg-control text-text-primary',
};

/** 52px primary action CTA. */
export function ActionButton({
  tone = 'primary',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: Tone }) {
  return (
    <button
      type="button"
      {...props}
      className={`flex h-[52px] w-full flex-col items-center justify-center rounded-xl text-sm font-semibold transition-[transform,opacity] active:scale-[0.98] disabled:opacity-50 ${TONES[tone]} ${className}`}
    />
  );
}

/** Small "Space · Flip" style hint, desktop only. */
export function HotkeyHint({ children }: { children: ReactNode }) {
  return <p className="hidden text-center text-[10px] text-text-muted md:block">{children}</p>;
}
