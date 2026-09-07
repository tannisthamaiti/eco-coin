/**
 * What an active token entitles a household to.
 *
 * Two shapes, and they behave differently at the edges:
 *
 *   PER TOKEN   the benefit scales. Six active tokens earn six times the
 *               electricity. Losing one loses a sixth, not the lot.
 *
 *   THRESHOLD   the benefit is a cliff. At 1000 tokens a household gets milk
 *               every day, at 999 it gets none. Crossing back down takes the
 *               whole thing away, which is why the assessment date below
 *               matters so much.
 *
 * Held here rather than in a table because the list is short, changes rarely,
 * and every change is a policy decision by the Trust rather than an
 * administrative one. When it becomes something an officer edits, it moves to
 * the database.
 */

export type BenefitKind = 'PER_TOKEN' | 'THRESHOLD';

export type Benefit = {
  id: string;
  kind: BenefitKind;
  /** Active tokens needed before anything is given. */
  threshold: number;
  /** For PER_TOKEN, how much each active token yields. */
  perToken?: number;
  unit: string;
  label: string;
  /** Where it is honoured today. Empty means everywhere. */
  place: string;
  /** False where the benefit exists on paper but has no delivery route yet. */
  live: boolean;
};

export const BENEFITS: Benefit[] = [
  {
    id: 'electricity',
    kind: 'PER_TOKEN',
    threshold: 1,
    perToken: 5,
    unit: 'units of free electricity each month',
    label: 'Free electricity',
    place: 'Jharkhand',
    // Live for the Jharkhand pilot. This is the one benefit with a scheme
    // behind it, 1 urban private-land tree for 5 free units, so a household
    // told it has earned units can be pointed at something real. The units
    // still reach the bill by hand, through the department, not through this
    // app, so the figure here is the claim rather than a receipt.
    live: true,
  },
  {
    id: 'rainbow',
    kind: 'PER_TOKEN',
    threshold: 1,
    perToken: 100,
    unit: 'Rainbow each month',
    label: 'Monthly Rainbow',
    place: '',
    // The mechanism is straightforward. The funding decision is not, so this
    // stays not-live until the Trust confirms it.
    live: false,
  },
  {
    id: 'medical',
    kind: 'THRESHOLD',
    threshold: 100,
    unit: '',
    label: 'Free medical consultation',
    place: 'to be confirmed',
    live: false,
  },
  {
    id: 'milk',
    kind: 'THRESHOLD',
    threshold: 1000,
    unit: '1 litre each day',
    label: 'Daily milk',
    place: 'Latehar town',
    live: false,
  },
  {
    id: 'greenzone',
    kind: 'THRESHOLD',
    threshold: 10000,
    unit: 'one week',
    label: 'A week at a green zone',
    place: 'Netarhat',
    live: false,
  },
];

export type Entitlement = {
  id: string;
  label: string;
  place: string;
  live: boolean;
  /** True when the household has enough active tokens. */
  earned: boolean;
  /** Active tokens still needed. Zero when earned. */
  shortfall: number;
  /** For PER_TOKEN, the amount earned. Null for THRESHOLD. */
  amount: number | null;
  unit: string;
  threshold: number;
};

/**
 * What a given number of active tokens entitles a household to.
 *
 * Deliberately a pure function of one number. The count comes from a snapshot
 * taken at the assessment date, so this never has to know about dates, and the
 * same call reproduces any past month exactly.
 */
export function entitlementsFor(activeTokens: number): Entitlement[] {
  return BENEFITS.map((b) => {
    const earned = activeTokens >= b.threshold;
    return {
      id: b.id,
      label: b.label,
      place: b.place,
      live: b.live,
      earned,
      shortfall: earned ? 0 : b.threshold - activeTokens,
      amount: b.kind === 'PER_TOKEN' && earned ? activeTokens * (b.perToken ?? 0) : null,
      unit: b.unit,
      threshold: b.threshold,
    };
  });
}

/**
 * The moment a month's entitlement is judged: midnight on the first.
 *
 * Fixed for the whole month on purpose. A token going inactive on the third
 * does not stop that month's milk, and a household is never told mid-month
 * that something has been taken away. It is reassessed next month.
 */
export function assessmentDate(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}
