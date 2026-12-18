import { useState } from 'react'
import { toCsv, toMarkdown } from '../engine/export.ts'
import { hasAnswers } from '../engine/fragility.ts'
import type { Graph } from '../engine/graph.ts'
import type { Payee, Plan, PlanRules } from '../engine/plan.ts'
import { count, money, payeeWords } from '../engine/words.ts'
import { LinkOutIcon } from './icons.tsx'
import type { Tree } from './useTree.ts'

const CURRENCIES = ['USD', 'EUR', 'GBP', 'INR', 'CAD', 'AUD', 'JPY']
const LEAST = 10
const MOST = 10_000
const HIGHEST = 1_000_000

interface Props {
  tree: Tree | null
  plan: Plan
  rules: PlanRules
  currency: string
  funding: boolean
  onRules: (rules: PlanRules) => void
  onCurrency: (currency: string) => void
  onFunding: (on: boolean) => void
  onPoint: (nodes: readonly number[] | null) => void
  onPick: (node: number) => void
  onAsk: (graph: Graph) => void
}

/** The slider moves in even ratios, so small budgets get as much room as large ones. */
const toSlide = (amount: number) => (Math.log(Math.min(MOST, Math.max(LEAST, amount)) / LEAST) / Math.log(MOST / LEAST)) * 100
const fromSlide = (slide: number) => {
  const raw = LEAST * (MOST / LEAST) ** (slide / 100)
  const step = raw < 100 ? 5 : raw < 1000 ? 25 : 250
  return Math.round(raw / step) * step
}

function save(text: string, name: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function Funding({ tree, plan, rules, currency, funding, onRules, onCurrency, onFunding, onPoint, onPick, onAsk }: Props) {
  const [copied, setCopied] = useState<'no' | 'yes' | 'failed'>('no')
  const knowsPeople = tree !== null && hasAnswers(tree.registry)
  const meta = {
    project: tree?.name ?? 'this app',
    packages: tree?.graph.nodes.length ?? 0,
    currency,
    budget: rules.budget,
    now: tree?.asOf ?? 0,
  }
  const symbol = (0).toLocaleString('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).replace(/[\d\s]/g, '')
  const change = (part: Partial<PlanRules>) => {
    setCopied('no')
    onRules({ ...rules, ...part })
  }
  const setBudget = (units: number) => change({ budget: Math.round(Math.min(HIGHEST, Math.max(0, units)) * 100) })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toMarkdown(plan, meta))
      setCopied('yes')
    } catch {
      setCopied('failed')
    }
  }
  const slug = (tree?.name ?? 'app').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'app'

  return (
    <div className="ledger" data-solid="">
      <h2>Hold up the thin ones</h2>
      <p className="lead">Set what you can give each month. More of it goes to roots that carry a lot and have few people behind them.</p>

      <form
        className="budget"
        onSubmit={(event) => {
          event.preventDefault()
          onFunding(true)
        }}
      >
        <div className="amount">
          <label htmlFor="budget">Monthly budget</label>
          <div className="amount-line">
            <span aria-hidden="true">{symbol}</span>
            <input
              id="budget"
              type="text"
              inputMode="numeric"
              value={rules.budget === 0 ? '' : Math.round(rules.budget / 100).toLocaleString('en-US')}
              placeholder="0"
              style={{ width: `${Math.max(2, Math.round(rules.budget / 100).toLocaleString('en-US').length) * 0.62}em` }}
              onChange={(event) => setBudget(Number(event.target.value.replace(/\D/g, '')))}
            />
            <select aria-label="Currency" value={currency} onChange={(event) => onCurrency(event.target.value)}>
              {CURRENCIES.map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            aria-label="Monthly budget"
            aria-valuetext={money(rules.budget, currency)}
            value={toSlide(rules.budget / 100)}
            style={{ '--filled': `${toSlide(rules.budget / 100)}%` } as React.CSSProperties}
            data-on={funding}
            onChange={(event) => setBudget(fromSlide(Number(event.target.value)))}
          />
        </div>
        <div className="rules">
          <label>
            Nobody gets less than
            <select value={rules.minimum} onChange={(event) => change({ minimum: Number(event.target.value) })}>
              {[100, 300, 500, 1000, 2500].map((value) => (
                <option key={value} value={value}>
                  {money(value, currency)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nobody gets more than
            <select value={rules.cap} onChange={(event) => change({ cap: Number(event.target.value) })}>
              {[0.1, 0.25, 0.5, 1].map((value) => (
                <option key={value} value={value}>
                  {value === 1 ? 'all of it' : `${value * 100}%`}
                </option>
              ))}
            </select>
          </label>
          <label>
            Pay at most
            <select value={rules.limit} onChange={(event) => change({ limit: Number(event.target.value) })}>
              {[5, 12, 25, 50].map((value) => (
                <option key={value} value={value}>
                  {value} payees
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={rules.onlyPayable} onChange={(event) => change({ onlyPayable: event.target.checked })} />
            Only packages with a funding page
          </label>
          {tree?.graph.knowsDev && (
            <label className="check">
              <input type="checkbox" checked={rules.onlyShipped} onChange={(event) => change({ onlyShipped: event.target.checked })} />
              Leave out dev tools
            </label>
          )}
        </div>
        {!funding && (
          <button type="submit" className="button wide" disabled={rules.budget === 0 || plan.payees.length === 0}>
            Split {money(rules.budget, currency)}
          </button>
        )}
      </form>

      {tree && !knowsPeople && plan.payees.length === 0 && (
        <div className="not-asked">
          <p className="plain-note">Funding pages come from npm, and npm has not answered yet. You can also untick “Only packages with a funding page” and split by weight alone.</p>
          {tree.asking.state === 'running' ? (
            <p role="status">Asking npm now.</p>
          ) : (
            <button type="button" className="button quiet" onClick={() => onAsk(tree.graph)}>
              Ask npm
            </button>
          )}
        </div>
      )}
      {tree && knowsPeople && plan.payees.length === 0 && rules.budget > 0 && (
        <p className="plain-note">No package in this group lists a funding page. Untick a box above to widen the search.</p>
      )}

      {funding && plan.payees.length > 0 && (
        <>
          <p className="summary" role="status">
            {money(rules.budget, currency)} a month reaches {count(plan.payees.length, 'payee')} and covers{' '}
            {count(plan.payees.reduce((sum, payee) => sum + payee.holdings.length, 0), 'package')}.
            {plan.split.belowMinimum && ' That is under your minimum, so all of it goes to the one that needs it most.'}
            {plan.split.capRaised && !plan.split.belowMinimum && ` There are too few payees to keep everyone under your limit, so the limit is ${Math.round(plan.split.cap * 100)}% here.`}
            {plan.passedOver > 0 && !plan.split.belowMinimum && ` ${count(plan.passedOver, 'other')} would have come in below ${money(rules.minimum, currency)} or past your limit on payees.`}
          </p>
          <ul className="payees" onPointerLeave={() => onPoint(null)}>
            {plan.payees.map((payee) => (
              <PayeeRow key={payee.key} payee={payee} most={plan.payees[0]!.amount} currency={currency} asOf={tree?.asOf ?? 0} onPoint={onPoint} onPick={onPick} />
            ))}
          </ul>
          <div className="exports">
            <button type="button" className="button" onClick={() => save(toCsv(plan, meta), `${slug}-funding.csv`, 'text/csv')}>
              Download CSV
            </button>
            <button type="button" className="button quiet" onClick={() => save(toMarkdown(plan, meta), `${slug}-funding.md`, 'text/markdown')}>
              Download summary
            </button>
            <button type="button" className="button quiet" onClick={() => void copy()}>
              {copied === 'yes' ? 'Copied' : 'Copy summary'}
            </button>
            <button type="button" className="text-button" onClick={() => onFunding(false)}>
              Clear the split
            </button>
            {copied === 'failed' && <p role="alert">This browser blocked copying. Use Download summary instead.</p>}
          </div>
          <p className="plain-note">Seedora never moves money. It gives you the amounts and the links, and you pay each one where they ask to be paid.</p>
        </>
      )}

      {plan.unpayable.length > 0 && knowsPeople && (
        <div className="unpayable">
          <h3>Thin, with nowhere to send money</h3>
          <p>These carry weight and list no funding page. An hour on their issues may do more than a payment would.</p>
          <ul>
            {plan.unpayable.slice(0, 8).map((item) => (
              <li key={item.name}>
                <button type="button" className="name-button" onPointerEnter={() => onPoint(item.nodes)} onPointerLeave={() => onPoint(null)} onClick={() => onPick(item.nodes[0]!)}>
                  {item.name}
                </button>
              </li>
            ))}
            {plan.unpayable.length > 8 && <li>and {plan.unpayable.length - 8} more</li>}
          </ul>
        </div>
      )}
    </div>
  )
}

interface RowProps {
  payee: Payee & { amount: number }
  most: number
  currency: string
  asOf: number
  onPoint: (nodes: readonly number[] | null) => void
  onPick: (node: number) => void
}

function PayeeRow({ payee, most, currency, asOf, onPoint, onPick }: RowProps) {
  const nodes = payee.holdings.flatMap((item) => item.nodes)
  return (
    <li onPointerEnter={() => onPoint(nodes)} onFocus={() => onPoint(nodes)} onBlur={() => onPoint(null)}>
      <div className="payee-top">
        <strong className="payee-amount">{money(payee.amount, currency)}</strong>
        <span className="payee-name">{payee.label}</span>
        {payee.url ? (
          <a href={payee.url} target="_blank" rel="noreferrer" aria-label={`Open the funding page of ${payee.label}`}>
            Funding page
            <LinkOutIcon size={16} />
          </a>
        ) : (
          <span className="payee-none">No funding page</span>
        )}
      </div>
      <svg className="payee-root" viewBox="0 0 600 14" preserveAspectRatio="none" aria-hidden="true">
        <path d="M0 4.4C90 1.6 160 5 260 4.1c130-1.300 220 1.200 340 2.700-120 1.700-220 3-340 2.800C160 9.400 90 12.600 0 9.800Z" style={{ transform: `scaleX(${Math.max(0.03, payee.amount / most)})` }} />
      </svg>
      <p>{payeeWords(payee, asOf)}</p>
      {payee.holdings.length > 1 && (
        <details>
          <summary>See all {payee.holdings.length} packages</summary>
          <p>
            {payee.holdings.map((item, i) => (
              <span key={item.name}>
                {i > 0 && ', '}
                <button type="button" className="name-button" onClick={() => onPick(item.nodes[0]!)}>
                  {item.name}
                </button>
              </span>
            ))}
          </p>
        </details>
      )}
    </li>
  )
}
