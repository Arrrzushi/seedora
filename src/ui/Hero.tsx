import type { Graph } from '../engine/graph.ts'
import { hasAnswers } from '../engine/fragility.ts'
import { count } from '../engine/words.ts'
import type { SampleKey } from '../samples/index.ts'
import { Seed } from './icons.tsx'
import { OpenFile } from './OpenFile.tsx'
import { namesIn, type Problem, type Tree } from './useTree.ts'

interface Props {
  tree: Tree | null
  problem: Problem | null
  reading: boolean
  thinCount: number
  onOpen: (files: Iterable<File>) => void
  onSample: (key: SampleKey) => void
  onAsk: (graph: Graph, only?: string[]) => void
  onStop: () => void
  onSkip: () => void
}

export function Hero(props: Props) {
  const { tree, problem, onOpen } = props
  const own = tree !== null && tree.sample === null
  return (
    <header className="hero" data-ground="">
      <div className="masthead">
        <a className="wordmark" href="#top" id="top">
          <Seed />
          Seedora
        </a>
        <nav aria-label="Page">
          <a href="#fund">Split a budget</a>
          <a href="#numbers">How the numbers work</a>
          <a href="https://github.com/Arrrzushi/seedora">Source</a>
        </nav>
      </div>
      <div className="hero-words">
        {own ? (
          <Result {...props} tree={tree} />
        ) : (
          <>
            <h1>See what your app is standing on</h1>
            <p className="lead">
              Drop in a lockfile. Seedora draws every package beneath your app, finds the thin roots that few people hold up, and splits a monthly budget between them.
            </p>
            <div className="hero-act">
              <OpenFile className="button" onOpen={onOpen}>
                Open a lockfile
              </OpenFile>
              <p>
                package-lock.json, pnpm-lock.yaml, yarn.lock or package.json. It is read in this browser and never uploaded.
              </p>
            </div>
          </>
        )}
        {problem && (
          <div className="problem" role="alert" data-solid="">
            <strong>{problem.message}</strong> {problem.hint}
          </div>
        )}
      </div>
    </header>
  )
}

/** What the headline becomes once someone has opened their own file. */
function Result({ tree, reading, thinCount, onOpen, onSample, onAsk, onStop, onSkip }: Props & { tree: Tree }) {
  const { graph, asking, registry } = tree
  const total = graph.nodes.length
  const asked = graph.nodes.filter((node) => node.direct).length
  const names = namesIn(graph)
  const failed = [...registry].filter(([, info]) => info.status === 'failed').map(([name]) => name)
  const missing = [...registry.values()].filter((info) => info.status === 'missing').length

  return (
    <>
      <h1 className="result">
        <span className="app-name">{tree.name}</span> stands on {count(total, 'package')}
      </h1>
      <p className="lead">
        {graph.topLevelOnly
          ? 'A package.json only lists the first layer. Open the lockfile next to it to see everything below.'
          : total === asked
            ? 'You asked for every one of them.'
            : `You asked for ${asked.toLocaleString('en-US')}. The other ${(total - asked).toLocaleString('en-US')} came along with them.`}
        {graph.inferredDirect && ' This file does not say which ones you asked for, so that is worked out. Drop the package.json in with it to be exact.'}
      </p>

      {asking.state === 'waiting' && (
        <div className="ask">
          <p>
            <strong>Who holds them up?</strong> To find out, Seedora sends {names.length === 1 ? 'one package name' : `these ${names.length.toLocaleString('en-US')} package names`} to the public npm registry. Nothing else leaves this page.
          </p>
          <div className="ask-buttons">
            <button type="button" className="button" onClick={() => onAsk(graph)}>
              Ask npm
            </button>
            <button type="button" className="button quiet" onClick={onSkip}>
              Skip, stay offline
            </button>
          </div>
        </div>
      )}
      {asking.state === 'running' && (
        <div className="ask">
          <p role="status">
            npm has answered for {asking.done.toLocaleString('en-US')} of {asking.total.toLocaleString('en-US')}. Watch the thin roots dry out below.
          </p>
          <progress max={asking.total} value={asking.done} aria-label="Packages looked up" />
          <div className="ask-buttons">
            <button type="button" className="button quiet" onClick={onStop}>
              Stop asking
            </button>
          </div>
        </div>
      )}
      {asking.state === 'done' && (
        <div className="ask">
          <p role="status">
            {!hasAnswers(registry) ? 'npm could not be reached. Check your connection, then ask again.' : thinCount === 0 ? (failed.length > 0 ? 'npm has answered in part. No heavy root it knows of is held up by few people.' : 'npm has answered. No heavy root here is held up by few people.') : `npm has answered. ${count(thinCount, 'root')} here ${thinCount === 1 ? 'is' : 'are'} thin: heavily used, with few people behind ${thinCount === 1 ? 'it' : 'them'}.`}
            {missing > 0 && ` ${count(missing, 'package is', 'packages are')} not public on npm, so ${missing === 1 ? 'it is' : 'they are'} left out of the split.`}
            {failed.length > 0 && hasAnswers(registry) && ` npm did not answer for ${count(failed.length, 'package')}.`}
          </p>
          <div className="ask-buttons">
            {hasAnswers(registry) && (
              <a className="button" href="#fund">
                Split a budget
              </a>
            )}
            {failed.length > 0 && (
              <button type="button" className="button quiet" onClick={() => onAsk(graph, failed)}>
                Ask again for {failed.length === 1 ? 'that one' : `those ${failed.length}`}
              </button>
            )}
          </div>
        </div>
      )}
      {asking.state === 'skipped' && (
        <div className="ask">
          <p>
            {registry.size > 0 ? `Stopped after ${count(registry.size, 'package')}.` : 'Nothing was sent.'} You can still see what rests on what. The split will follow weight alone where npm was not asked.
          </p>
          <div className="ask-buttons">
            <button type="button" className="button" onClick={() => onAsk(graph, registry.size > 0 ? names.filter((name) => registry.get(name)?.status !== 'ok') : undefined)}>
              Ask npm
            </button>
          </div>
        </div>
      )}
      <p className="again">
        <OpenFile className="text-button" onOpen={onOpen}>
          Open another file
        </OpenFile>
        <button type="button" className="text-button" disabled={reading} onClick={() => onSample('site')}>
          Back to the sample
        </button>
      </p>
    </>
  )
}
