'use client';

import Link from 'next/link';
import { Check } from 'lucide-react';

export type JourneyStep = 'flights' | 'seats' | 'payment' | 'pass';

const STEPS: Array<{ key: JourneyStep; label: string; num: number }> = [
  { key: 'flights', label: 'Select Flight', num: 1 },
  { key: 'seats', label: 'Choose Seats', num: 2 },
  { key: 'payment', label: 'Payment', num: 3 },
  { key: 'pass', label: 'Boarding Pass', num: 4 },
];

export function BookingJourneyBar({
  current,
  backHref,
}: {
  current: JourneyStep;
  backHref?: string;
}) {
  const currentIdx = STEPS.findIndex((s) => s.key === current);

  return (
    <div className="row-between no-print" style={{ flexWrap: 'wrap', gap: 12 }}>
      <nav className="checkout-stepper" aria-label="Booking progress">
        {STEPS.map((step, idx) => {
          const isDone = idx < currentIdx;
          const isActive = idx === currentIdx;
          const cls = ['step-pill'];
          if (isDone) cls.push('is-done');
          if (isActive) cls.push('is-active');

          return (
            <span key={step.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span className={cls.join(' ')}>
                {isDone ? <Check size={12} strokeWidth={2.8} /> : <span>{step.num}.</span>}{' '}
                <span>{step.label}</span>
              </span>
              {idx < STEPS.length - 1 && <span className="step-sep" />}
            </span>
          );
        })}
      </nav>

      {backHref && (
        <Link href={backHref} className="btn btn--ghost btn--sm">
          ← Modify search
        </Link>
      )}
    </div>
  );
}
