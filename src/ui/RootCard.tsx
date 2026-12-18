import { useEffect, useRef } from 'react'
import type { Graph } from '../engine/graph.ts'
import type { Holding, Plan } from '../engine/plan.ts'
import { count, handsWords, loadWords, money, shortNumber } from '../engine/words.ts'
import { CloseIcon, LinkOutIcon } from './icons.tsx'

interface Props {
  graph: Graph
  /** From this package up to the one the app asked for. */
  route: number[]
  item: Holding
  asOf: number
  appName: string
  payment: Plan['payees'][number] | undefined
  currency: string
  onVisit: (node: number) => void
  onClose: () => void
}

export function RootCard({ graph, route, item, asOf, appName, payment, currency, onVisit, onClose }: Props) {
  const node = graph.nodes[route[0]!]!
  const { info } = item
  const others = node.dependents.length - (node.parent === -1 ? 0 : 1)
  const heading = useRef<HTMLHeadingElement>(null)
  const opener = useRef<Element | null>(null)

  useEffect(() => {
    opener.current = document.activeElement
    heading.current?.focus({ preventScroll: true })
    return () => {
      if (opener.current instanceof HTMLElement && opener.current.isConnected) opener.current.focus({ preventScroll: true })
    }
  }, [])

  return (
    <aside className="card" aria-label={`About ${node.name}`} data-solid="">
      <button type="button" className="card-close" onClick={onClose} aria-label="Close">
        <CloseIcon />
      </button>
      <h2 ref={heading} tabIndex={-1}>
        {node.name}
      </h2>
      <p className="card-version">
        {graph.topLevelOnly ? `You ask for ${node.version}` : `${node.version} installed`}
        {info?.status === 'ok' && info.latest !== node.version && `, ${info.latest} is the newest`}
        {item.versions.length > 1 && `. ${item.versions.length} versions in this tree`}
      </p>

      <h3>Why it is here</h3>
      <ol className="route">
        <li>{appName}</li>
        {route
          .slice(1)
          .reverse()
          .map((index) => (
            <li key={index}>
              <button type="button" className="name-button" onClick={() => onVisit(index)}>
                {graph.nodes[index]!.name}
              </button>
            </li>
          ))}
        <li aria-current="true">{node.name}</li>
      </ol>
      {others > 0 && <p>{count(others, 'other package')} here {others === 1 ? 'asks' : 'ask'} for it directly too.</p>}

      <h3>Who holds it up</h3>
      <p>
        {loadWords(item)} {info ? handsWords(info, asOf).join(' ') : 'npm has not been asked about it.'}
        {info?.status === 'ok' && info.downloads !== null && ` ${shortNumber(info.downloads)} downloads last week.`}
      </p>
      {payment && (
        <p className="card-paid">
          <span className="sprout-dot" />
          {money(payment.amount, currency)} a month goes to {payment.label}, which covers {payment.holdings.length === 1 ? 'this package' : `this and ${count(payment.holdings.length - 1, 'other')}`}.
        </p>
      )}
      {info?.status !== 'missing' && (
        <p className="card-links">
          <a href={`https://www.npmjs.com/package/${node.name}`} target="_blank" rel="noreferrer">
            npm page
            <LinkOutIcon size={16} />
          </a>
          {info?.funding && (
            <a href={info.funding} target="_blank" rel="noreferrer">
              Funding page
              <LinkOutIcon size={16} />
            </a>
          )}
          {info?.status === 'ok' && !info.funding && <span>No funding page listed</span>}
        </p>
      )}
    </aside>
  )
}
