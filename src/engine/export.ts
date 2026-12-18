import type { Plan } from './plan.ts'
import { count, money, payeeWords } from './words.ts'

export interface ExportMeta {
  project: string
  packages: number
  currency: string
  budget: number
  now: number
}

/** Quotes a cell, and stops spreadsheets from running a name that starts like a formula. */
function cell(value: string | number): string {
  let text = String(value)
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) || text.startsWith("'") ? `"${text.replaceAll('"', '""')}"` : text
}

export function toCsv(plan: Plan, meta: ExportMeta): string {
  const rows: (string | number)[][] = [
    ['pay_to', 'amount', 'currency', 'funding_page', 'packages', 'why'],
    ...plan.payees.map((payee) => [
      payee.label,
      (payee.amount / 100).toFixed(2),
      meta.currency,
      payee.url ?? '',
      payee.holdings.map((item) => item.name).join(' '),
      payeeWords(payee, meta.now),
    ]),
  ]
  return rows.map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

/** Keeps package names from turning into markdown. */
const plain = (text: string) => text.replace(/([\\`*_[\]<>|])/g, '\\$1')

export function toMarkdown(plan: Plan, meta: ExportMeta): string {
  const date = new Date(meta.now).toISOString().slice(0, 10)
  const lines = [
    `# Monthly funding for ${plain(meta.project)}`,
    '',
    `${money(meta.budget, meta.currency)} a month, split between ${count(plan.payees.length, 'payee')}. ` +
      `Worked out on ${date} from ${count(meta.packages, 'package')} in the lockfile. Nothing has been paid yet.`,
    '',
    '## Who to pay',
    '',
    ...plan.payees.map((payee) => {
      const label = payee.url ? `[${plain(payee.label)}](${payee.url})` : `${plain(payee.label)} (no funding page listed)`
      return `- **${money(payee.amount, meta.currency)}** to ${label}. ${plain(payeeWords(payee, meta.now))}`
    }),
  ]
  if (plan.unpayable.length > 0) {
    lines.push(
      '',
      '## Thin roots with nowhere to send money',
      '',
      'These carry weight and have few people behind them, but list no funding page. Time may help more than money.',
      '',
      ...plan.unpayable.slice(0, 10).map((item) => `- ${plain(item.name)}`),
    )
  }
  return `${lines.join('\n')}\n`
}
