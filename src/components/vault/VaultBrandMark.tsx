import type { RefObject } from 'react';

interface VaultBrandMarkProps {
  markRef?: RefObject<HTMLDivElement | null>;
}

/**
 * Calm, minimalist Shield-Aperture SVG emblem.
 */
export const VaultBrandMark = ({ markRef }: VaultBrandMarkProps) => {
  return (
    <div
      ref={markRef}
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-primary shadow-xs"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        className="vault-brand-svg"
      >
        <path
          d="M12 2.5L4.5 5.5V11.2C4.5 16.1 7.7 20.4 12 21.8C16.3 20.4 19.5 16.1 19.5 11.2V5.5L12 2.5Z"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          className="vault-brand-path"
        />
        <circle
          cx="12"
          cy="11.5"
          r="3.2"
          stroke="currentColor"
          strokeWidth="1.6"
          className="vault-brand-ring"
        />
        <path
          d="M9.6 13.9L14.4 9.1"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          className="vault-brand-slash"
        />
      </svg>
    </div>
  );
};
