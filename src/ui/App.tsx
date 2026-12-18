import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { pathToApp, type Graph } from '../engine/graph.ts'
import { holdingsOf, isThin, makePlan, type Holding, type PlanRules } from '../engine/plan.ts'
import type { RootLayout } from '../roots/layout.ts'
import { Bar } from './Bar.tsx'
import { Finding } from './Finding.tsx'
import { Funding } from './Funding.tsx'
import { Ground, type Label } from './ground.ts'
import { Hero } from './Hero.tsx'
import { HoverName, type Hover } from './HoverName.tsx'
import { Numbers } from './Numbers.tsx'
import { RootCard } from './RootCard.tsx'
import { Strata } from './Strata.tsx'
import { useTree } from './useTree.ts'

const START: PlanRules = { budget: 20_000, minimum: 500, cap: 0.25, limit: 12, onlyShipped: false, onlyPayable: true }
const MOST_LABELS = 34
const MOST_LABELS_PHONE = 18

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export function App() {
  const { tree, problem, reading, openSample, openFiles, askNpm, stopAsking, skip } = useTree()
  const [drawn, setDrawn] = useState<{ graph: Graph; layout: RootLayout } | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [hover, setHover] = useState<Hover | null>(null)
  const [pointedPayee, setPointedPayee] = useState<readonly number[] | null>(null)
  const [rules, setRules] = useState(START)
  const [currency, setCurrency] = useState('USD')
  const [funding, setFunding] = useState(false)
  const [dropping, setDropping] = useState(false)
  const [ground, setGround] = useState<Ground | null>(null)

  const canvas = useRef<HTMLCanvasElement>(null)
  const soil = useRef<HTMLElement>(null)
  const fund = useRef<HTMLElement>(null)
  const pane = useRef<HTMLDivElement>(null)
  const labels = useRef<HTMLDivElement>(null)

  const graph = tree?.graph ?? null
  // While the old roots draw back, the drawing still belongs to the last file. Nothing new may be placed on it.
  const layout = drawn && drawn.graph === graph ? drawn.layout : null
  const holdings = useMemo(() => (tree ? holdingsOf(tree.graph, tree.registry, tree.asOf) : []), [tree])
  const byNode = useMemo(() => {
    const map: Holding[] = []
    for (const item of holdings) for (const node of item.nodes) map[node] = item
    return map
  }, [holdings])
  const thin = useMemo(() => holdings.filter(isThin).sort((a, b) => b.weight - a.weight || (a.name < b.name ? -1 : 1)), [holdings])
  const plan = useMemo(() => makePlan(holdings, rules), [holdings, rules])
  const funded = useMemo(
    () => new Set(funding ? plan.payees.flatMap((payee) => payee.holdings.flatMap((item) => item.nodes)) : []),
    [funding, plan],
  )

  useEffect(() => void openSample('site'), [openSample])

  useEffect(() => {
    const made = new Ground(
      canvas.current!,
      { soil: soil.current!, fund: fund.current!, pane: pane.current!, labels: labels.current!, finding: () => document.querySelector('.finding-words') },
      {
        onHover: (node, x, y) => setHover(node === null ? null : { node, x, y }),
        onPick: (node) => {
          setHover(null)
          setSelected((current) => (current === node ? null : node))
        },
      },
    )
    made.resize()
    const onResize = () => {
      const next = made.resize()
      if (next) setDrawn(next)
    }
    window.addEventListener('resize', onResize)
    // It owns browser resources, so it can only be made once the canvas is on the page.
    setGround(made)
    return () => {
      window.removeEventListener('resize', onResize)
      made.destroy()
    }
  }, [])

  useEffect(() => {
    if (!ground || !graph) return
    let live = true
    void ground.show(graph).then((next) => {
      if (live) setDrawn({ graph, layout: next })
    })
    return () => {
      live = false
    }
  }, [ground, graph])

  // Each time facts arrive, roots with few people behind them dry out a little more.
  useEffect(() => {
    ground?.setFragile((node) => {
      const item = byNode[node]
      return item?.fragility && item.load > 0 ? clamp((item.fragility.score - 0.52) / 0.3) : 0
    })
  }, [ground, byNode, layout])

  useEffect(() => ground?.setFunded(funded), [ground, funded, layout])

  const lit = useMemo(() => (hover ? [hover.node] : (pointedPayee ?? (selected === null ? [] : [selected]))), [hover, pointedPayee, selected])
  useEffect(() => ground?.choose(lit), [ground, lit, layout])

  useEffect(() => {
    if (!ground || !graph || !layout) return
    const thinNodes = new Set(thin.flatMap((item) => item.nodes))
    const heavy = graph.nodes
      .map((node) => ({ node: node.index, text: node.name, thin: thinNodes.has(node.index), size: node.load * (thinNodes.has(node.index) ? 1.5 : 1) }))
      .filter((item) => item.size >= 2)
      .sort((a, b) => b.size - a.size)
      .slice(0, layout.width < 900 ? MOST_LABELS_PHONE : MOST_LABELS) satisfies Label[]
    ground.setLabels(heavy)
  }, [ground, graph, layout, thin])

  const open = useCallback(
    async (files: Iterable<File>) => {
      if (!(await openFiles(files))) return
      setSelected(null)
      setFunding(false)
      window.scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' })
    },
    [openFiles],
  )

  const sample = useCallback(
    (key: 'site' | 'site2025') => {
      setSelected(null)
      setFunding(false)
      void openSample(key)
    },
    [openSample],
  )

  useEffect(() => {
    let depth = 0
    const carriesFile = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false
    const enter = (event: DragEvent) => {
      if (!carriesFile(event)) return
      event.preventDefault()
      depth++
      setDropping(true)
    }
    const over = (event: DragEvent) => {
      if (carriesFile(event)) event.preventDefault()
    }
    const leave = () => {
      depth = Math.max(0, depth - 1)
      if (depth === 0) setDropping(false)
    }
    const drop = (event: DragEvent) => {
      if (!carriesFile(event)) return
      event.preventDefault()
      depth = 0
      setDropping(false)
      void open(event.dataTransfer!.files)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
    }
  }, [open])

  const closeCard = useCallback(() => setSelected(null), [])
  useEffect(() => {
    if (selected === null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeCard()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, closeCard])

  /** Chooses a package and brings its root into view. */
  const visit = useCallback(
    (node: number) => {
      setSelected(node)
      if (ground && layout) window.scrollTo({ top: ground.scrollFor(node), behavior: calm() ? 'auto' : 'smooth' })
    },
    [ground, layout],
  )

  const payeeOf = (node: number) => plan.payees.find((payee) => payee.holdings.some((item) => item.nodes.includes(node)))

  return (
    <>
      <canvas ref={canvas} className="ground" aria-hidden="true" />
      <div ref={labels} className="root-names" aria-hidden="true" />
      {hover && graph && graph.nodes[hover.node] && <HoverName hover={hover} node={graph.nodes[hover.node]!} item={byNode[hover.node]} />}

      <a className="skip" href="#fund">
        Skip the drawing and go to the funding split
      </a>
      <Bar tree={tree} holdings={holdings} reading={reading} onOpen={open} onVisit={visit} />

      <main>
        <Hero tree={tree} problem={problem} reading={reading} thinCount={thin.length} onOpen={open} onSample={sample} onAsk={askNpm} onStop={stopAsking} onSkip={skip} />
        <section ref={soil} className="strata" data-ground="" aria-label="The packages beneath the app, by distance" style={{ height: drawn ? drawn.layout.depth : '160vh' }}>
          {tree && layout && <Strata tree={tree} layout={layout} onVisit={visit} onSample={sample} />}
        </section>
        <Finding tree={tree} thin={thin} onVisit={visit} onAsk={askNpm} />
        <section ref={fund} id="fund" className="fund" data-ground="">
          <div ref={pane} className="fund-pane" aria-hidden="true" />
          <Funding
            tree={tree}
            plan={plan}
            rules={rules}
            currency={currency}
            funding={funding}
            onRules={setRules}
            onCurrency={setCurrency}
            onFunding={setFunding}
            onPoint={setPointedPayee}
            onPick={setSelected}
            onAsk={askNpm}
          />
        </section>
        <Numbers tree={tree} example={thin[0] ?? holdings[0]} />
      </main>

      {selected !== null && graph?.nodes[selected] && byNode[selected] && (
        <RootCard
          key={selected}
          graph={graph}
          route={pathToApp(graph.nodes, selected)}
          item={byNode[selected]}
          asOf={tree!.asOf}
          appName={tree!.name}
          payment={funding ? payeeOf(selected) : undefined}
          currency={currency}
          onVisit={visit}
          onClose={closeCard}
        />
      )}
      {dropping && <div className="drop-here">Drop the lockfile anywhere</div>}
    </>
  )
}
