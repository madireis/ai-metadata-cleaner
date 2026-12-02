import { animate, createTimeline, spring, stagger, svg } from 'animejs';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

let activeBeamAnim: ReturnType<typeof animate> | null = null;

export function playVaultEntrance(root: HTMLElement): void {
  if (prefersReducedMotion()) return;

  const reveals = root.querySelectorAll<HTMLElement>('.anim-reveal');
  if (reveals.length > 0) {
    animate(reveals, {
      opacity: [0, 1],
      translateY: [10, 0],
      duration: 500,
      delay: stagger(65),
      ease: spring({ stiffness: 280, damping: 24 }),
    });
  }

  const brandLines = root.querySelectorAll(
    '.vault-brand-path, .vault-brand-ring, .vault-brand-slash',
  );
  if (brandLines.length > 0) {
    animate(svg.createDrawable(brandLines), {
      draw: ['0 0', '0 1'],
      duration: 680,
      delay: stagger(90),
      ease: 'outQuad',
    });
  }
}

export function playBrandReaction(
  markEl: HTMLElement | null,
  state: 'scanning' | 'verified',
): void {
  if (!markEl || prefersReducedMotion()) return;

  if (state === 'scanning') {
    animate(markEl, {
      scale: [1, 0.94, 1.03, 1],
      duration: 360,
      ease: 'outQuad',
    });
  } else {
    animate(markEl, {
      scale: [1, 1.08, 1],
      duration: 420,
      ease: spring({ stiffness: 320, damping: 18 }),
    });
  }
}

export function setDropzoneBeamActive(
  beamEl: HTMLElement | null,
  dropzoneEl: HTMLElement | null,
  active: boolean,
): void {
  if (activeBeamAnim) {
    activeBeamAnim.pause();
    activeBeamAnim = null;
  }

  if (!beamEl || !dropzoneEl) return;

  if (!active || prefersReducedMotion()) {
    beamEl.style.opacity = '0';
    beamEl.style.transform = 'translateY(0)';
    return;
  }

  const travel = Math.max(40, dropzoneEl.clientHeight - 4);
  beamEl.style.opacity = '0.85';
  activeBeamAnim = animate(beamEl, {
    translateY: [0, travel],
    duration: 950,
    ease: 'inOutSine',
    loop: true,
    alternate: true,
  });
}

export function playRowLedgerReveal(rowEl: HTMLElement | null): void {
  if (!rowEl || prefersReducedMotion()) return;

  const tl = createTimeline();
  tl.add(rowEl, {
    opacity: [0, 1],
    translateY: [-8, 0],
    duration: 360,
    ease: spring({ stiffness: 300, damping: 24 }),
  });

  const beforeItems = rowEl.querySelectorAll<HTMLElement>(
    '[data-ledger-before-item]',
  );
  if (beforeItems.length > 0) {
    tl.add(
      beforeItems,
      {
        opacity: [0, 1],
        translateX: [-6, 0],
        duration: 240,
        delay: stagger(35),
        ease: 'outQuad',
      },
      '-=180',
    );
  }

  const checkPaths = rowEl.querySelectorAll(
    '.verified-check-ring, .verified-check-tick',
  );
  if (checkPaths.length > 0) {
    tl.add(
      svg.createDrawable(checkPaths),
      {
        draw: ['0 0', '0 1'],
        duration: 420,
        delay: stagger(100),
        ease: 'outCubic',
      },
      '-=140',
    );
  }
}
