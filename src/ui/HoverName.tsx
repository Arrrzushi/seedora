import type { GraphNode } from '../engine/graph.ts'
import type { Holding } from '../engine/plan.ts'
import { count, percent } from '../engine/words.ts'

export interface Hover {
  node: number
  x: number
  y: number
}

/** A short name tag that follows the pointer along a root. */
export function HoverName({ hover, node, item }: { hover: Hover; node: GraphNode; item: Holding | undefined }) {
  const left = hover.x > window.innerWidth - 260
  const above = hover.y > window.innerHeight - 110
  return (
    <div
      className="hover-name"
      aria-hidden="true"
      style={{ transform: `translate(${hover.x + (left ? -16 : 18)}px, ${hover.y + (above ? -14 : 18)}px) translate(${left ? '-100%' : '0'}, ${above ? '-100%' : '0'})` }}
    >
      <strong>{node.name}</strong>
      <span>
        {node.load === 0 ? 'Nothing else rests on it' : `${count(node.load, 'package')}, ${percent(item?.share ?? 0)} of the tree, ${node.load === 1 ? 'rests' : 'rest'} on it`}
      </span>
    </div>
  )
}
