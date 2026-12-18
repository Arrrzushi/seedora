import { count } from '../engine/words.ts'
import type { Band, RootLayout } from '../roots/layout.ts'
import { hasAnswers } from '../engine/fragility.ts'
import type { SampleKey } from '../samples/index.ts'
import { RootSwatch } from './icons.tsx'
import type { Tree } from './useTree.ts'

interface Props {
  tree: Tree
  layout: RootLayout
  onVisit: (node: number) => void
  onSample: (key: SampleKey) => void
}

const DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

function title(band: Band): string {
  if (band.from === 1) return 'What you asked for'
  if (band.from === 2) return 'What those brought along'
  return band.to > band.from ? `${band.from} to ${band.to} steps down` : `${band.from} steps down`
}

/** One note per stratum. Depth in the soil is distance from the app. */
export function Strata({ tree, layout, onVisit, onSample }: Props) {
  const { graph, sample } = tree
  const knowsPeople = hasAnswers(tree.registry)
  return layout.bands.map((band, index) => {
    const here = graph.nodes.filter((node) => node.depth >= band.from && node.depth <= band.to)
    const heaviest = here.filter((node) => node.load > 1).sort((a, b) => b.load - a.load).slice(0, 2)
    return (
      <div key={band.from} className={index === 0 ? 'note is-first' : 'note'} style={{ top: band.top }}>
        <div className="note-plate">
          <h2>{index === 0 && sample ? 'What this site asked for' : title(band)}</h2>
          <p>
            {index === 0 && sample
              ? `A sample: the real ${count(graph.nodes.length, 'package')} under ${sample === 'site' ? 'Seedora itself' : 'the 2025 version of Seedora'}, with npm facts from ${DAY.format(tree.asOf)}.`
              : `${count(band.count, 'package')}${band.from === 1 ? ', one step from the app.' : band.from === 2 ? ', two steps from the app.' : '.'}`}
          </p>
          {heaviest.length > 0 && index > 0 && (
            <p>
              {heaviest.map((node, i) => (
                <span key={node.id}>
                  {i > 0 && ' '}
                  <button type="button" className="name-button" onClick={() => onVisit(node.index)}>
                    {node.name}
                  </button>{' '}
                  {i === 0 ? `holds up ${count(node.load, 'other', 'others')}.` : `holds up ${node.load.toLocaleString('en-US')}.`}
                </span>
              ))}
            </p>
          )}
          {index === 0 && (
            <ul className="key" aria-label="How to read the roots">
              <li>
                <RootSwatch kind="heavy" />
                Swollen: a lot rests on it
              </li>
              <li>
                <RootSwatch kind="thin" />
                {knowsPeople ? 'Dry and pinched: few hold it up' : 'Dry and pinched: shown once npm is asked'}
              </li>
              <li>
                <RootSwatch kind="funded" />
                Green: in your budget
              </li>
            </ul>
          )}
          {index === 0 && sample && (
            <button type="button" className="text-button" onClick={() => onSample(sample === 'site' ? 'site2025' : 'site')}>
              {sample === 'site' ? 'Try a big one: 975 packages' : 'Back to the 174 of today'}
            </button>
          )}
        </div>
      </div>
    )
  })
}
