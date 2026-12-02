import type { RefObject } from 'react';

interface VaultBrandMarkProps {
  markRef?: RefObject<HTMLDivElement | null>;
}

/**
 * Bespoke Vault Shield-Aperture SVG emblem styled within Untitled UI's framed surface tokens.
 */
export const VaultBrandMark = ({ markRef }: VaultBrandMarkProps) => {
  return (
    <div
      ref={markRef}
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary text-fg-brand-secondary shadow-xs ring-1 ring-secondary ring-inset"
    >
      <svg
        width="22"
        height="22"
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
          r="3.5"
          stroke="currentColor"
          strokeWidth="1.6"
          className="vault-brand-ring"
        />
        <path
          d="M9.5 14L14.5 9"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          className="vault-brand-slash"
        />
      </svg>
    </div>
  );
};
