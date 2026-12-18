export interface Claim {
  key: string
  weight: number
}

export interface SplitRules {
  /** Whole cents. */
  budget: number
  /** Nobody is paid less than this. Small payments are eaten by card fees. */
  minimum: number
  /** Largest share one payee can take, from 0 to 1. */
  cap: number
  /** Most payees to send money to. */
  limit: number
}

export interface Split {
  /** Whole cents per key. Always adds up to the budget exactly. */
  amounts: Map<string, number>
  /** The cap that was used. Higher than asked when there are too few payees to place the whole budget under it. */
  cap: number
  capRaised: boolean
  /** True when the budget is too small for even one minimum payment. */
  belowMinimum: boolean
}

/** Shares money by weight, with nobody over the ceiling. What is cut from one goes to the rest. */
function share(claims: Claim[], budget: number, ceiling: number): number[] {
  const out = new Array<number>(claims.length).fill(0)
  let open = claims.map((_, index) => index)
  let left = budget
  while (open.length > 0) {
    const weight = open.reduce((sum, index) => sum + claims[index]!.weight, 0)
    const over = open.filter((index) => (left * claims[index]!.weight) / weight > ceiling)
    if (over.length === 0) {
      for (const index of open) out[index] = (left * claims[index]!.weight) / weight
      return out
    }
    for (const index of over) out[index] = ceiling
    left -= ceiling * over.length
    open = open.filter((index) => !over.includes(index))
  }
  return out
}

/** Rounds down to whole cents, then hands the spare cents to the largest remainders. */
function toCents(values: number[], total: number): number[] {
  const cents = values.map((value) => Math.floor(value + 1e-9))
  const spare = total - cents.reduce((sum, value) => sum + value, 0)
  const order = values
    .map((value, index) => ({ index, rest: value - cents[index]! }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index)
  for (let i = 0; i < spare; i++) cents[order[i % order.length]!.index]!++
  return cents
}

/**
 * Takes the heaviest claims that can each be paid at least the minimum.
 * Starting from as many as the budget could cover, it drops the lightest until everyone left clears it.
 */
export function splitBudget(claims: Claim[], rules: SplitRules): Split {
  const budget = Math.max(0, Math.round(rules.budget))
  const minimum = Math.max(1, Math.round(rules.minimum))
  const wanted = Math.min(1, Math.max(0, rules.cap))
  const ranked = claims
    .filter((claim) => claim.weight > 0 && Number.isFinite(claim.weight))
    .sort((a, b) => b.weight - a.weight || (a.key < b.key ? -1 : 1))
  const empty: Split = { amounts: new Map(), cap: wanted, capRaised: false, belowMinimum: false }
  if (budget === 0 || ranked.length === 0) return empty
  if (budget < minimum) {
    return { amounts: new Map([[ranked[0]!.key, budget]]), cap: 1, capRaised: wanted < 1, belowMinimum: true }
  }

  for (let count = Math.min(ranked.length, Math.max(1, rules.limit), Math.floor(budget / minimum)); count > 1; count--) {
    const chosen = ranked.slice(0, count)
    const cap = Math.max(wanted, 1 / count)
    const cents = toCents(share(chosen, budget, budget * cap), budget)
    if (cents.every((amount) => amount >= minimum)) {
      return {
        amounts: new Map(chosen.map((claim, index) => [claim.key, cents[index]!])),
        cap,
        capRaised: cap > wanted + 1e-9,
        belowMinimum: false,
      }
    }
  }
  return { ...empty, amounts: new Map([[ranked[0]!.key, budget]]), cap: 1, capRaised: wanted < 1 }
}
