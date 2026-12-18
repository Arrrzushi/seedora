import { hasAnswers } from '../engine/fragility.ts'
import type { Graph } from '../engine/graph.ts'
import type { Holding } from '../engine/plan.ts'
import { count, handsWords, loadWords } from '../engine/words.ts'
import { namesIn, type Tree } from './useTree.ts'

interface Props {
  tree: Tree | null
  thin: Holding[]
  onVisit: (node: number) => void
  onAsk: (graph: Graph) => void
}

/** The answer, at the bottom of everything, in one sentence. */
export function Finding({ tree, thin, onVisit, onAsk }: Props) {
  return (
    <section className="finding" data-ground="" aria-label="What was found">
      {tree && <Words tree={tree} thin={thin} onVisit={onVisit} onAsk={onAsk} />}
    </section>
  )
}

function Words({ tree, thin, onVisit, onAsk }: Props & { tree: Tree }) {
  const top = thin[0]
  const next = thin.slice(1, 4)
  const unanswered = [...tree.registry.values()].filter((info) => info.status === 'failed').length
  if (!hasAnswers(tree.registry)) {
    return (
      <div className="finding-words">
        <h2>This is bedrock. You know what carries weight, but not who carries it.</h2>
        <p>
          npm knows how many people can publish each package and when they last did. Asking sends {count(namesIn(tree.graph).length, 'package name')} to its public registry, and nothing else.
        </p>
        <button type="button" className="button pale" onClick={() => onAsk(tree.graph)}>
          Ask npm
        </button>
      </div>
    )
  }
  if (!top) {
    return (
      <div className="finding-words">
        <h2>This is bedrock, and nothing heavy on the way down hangs by a thread.</h2>
        <p>{unanswered > 0 ? `That is from what npm answered. It did not answer for ${count(unanswered, 'package')}, so this is not the whole picture.` : 'Every package that a real part of this tree rests on has several people behind it, or a recent release.'}</p>
        <a className="button pale" href="#fund">
          Split a budget anyway
        </a>
      </div>
    )
  }
  return (
    <div className="finding-words">
      <h2>
        The thinnest root down here is <span className="unbroken">{top.name}</span>
      </h2>
      <p>
        {loadWords(top)} {handsWords(top.info!, tree.asOf).join(' ')}
        {next.length > 0 && (
          <>
            {' '}
            {count(thin.length - 1, 'more', 'more')} {thin.length === 2 ? 'is' : 'are'} in a similar place, starting with{' '}
            {next.map((item, i) => (
              <span key={item.name}>
                {i > 0 && (i === next.length - 1 ? ' and ' : ', ')}
                <button type="button" className="name-button" onClick={() => onVisit(item.nodes[0]!)}>
                  {item.name}
                </button>
              </span>
            ))}
            .
          </>
        )}
      </p>
      <div className="ask-buttons">
        <a className="button pale" href="#fund">
          Split a budget between them
        </a>
        <button type="button" className="button outline" onClick={() => onVisit(top.nodes[0]!)}>
          Show me the root
        </button>
      </div>
    </div>
  )
}
