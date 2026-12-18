import { WEIGHTS, type Fragility } from '../engine/fragility.ts'
import type { Holding } from '../engine/plan.ts'
import { count, handsWords } from '../engine/words.ts'
import type { Tree } from './useTree.ts'

const show = (value: number) => value.toFixed(2)

/** Writes the sum out the way it was really done, with any missing sign left out. */
function sum({ hands, quiet, eyes, score }: Fragility): string {
  const signs = [
    { value: hands, weight: WEIGHTS.hands },
    { value: quiet, weight: WEIGHTS.quiet },
    { value: eyes, weight: WEIGHTS.eyes },
  ].filter((sign): sign is { value: number; weight: number } => sign.value !== null)
  const total = signs.reduce((all, sign) => all + sign.weight, 0)
  const raw = signs.reduce((all, sign) => all + sign.value * sign.weight, 0) / total
  const parts = signs.map((sign) => `${show(sign.value)} × ${sign.weight}`).join(' + ')
  const shown = signs.length < 3 ? `(${parts}) ÷ ${show(total)}` : parts
  return raw < score - 0.001 ? `${shown} = ${show(raw)}, raised to ${show(score)} because it is deprecated` : `${shown} = ${show(score)}`
}

/** The method in plain words, worked through once with a real package from the tree on screen. */
export function Numbers({ tree, example }: { tree: Tree | null; example: Holding | undefined }) {
  const parts = example?.fragility
  const date = tree ? new Date(tree.asOf).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : ''
  return (
    <section id="numbers" className="numbers" data-solid="">
      <div className="numbers-in">
        <h2>How the numbers work</h2>
        <div className="method">
          <div>
            <h3>What rests on a package</h3>
            <p>
              Seedora follows your lockfile and counts every package that would break without this one, directly or through others. That count, as a part of the whole tree, is how far its root swells.
            </p>
          </div>
          <div>
            <h3>How few hold it up</h3>
            <p>
              Three public signs from npm, each from 0 to 1. How few people can publish it counts for half. How long it has been quiet counts for 35%: a release within a year is 0, five years is 1. How few downloads it gets counts for 15%. A deprecated package scores at least 0.90. If npm leaves one out, the others share its part.
            </p>
            {example && parts && (
              <p className="worked">
                For {example.name}: {sum(parts)}. {handsWords(example.info!, tree!.asOf).join(' ')}
              </p>
            )}
          </div>
          <div>
            <h3>Who gets what</h3>
            <p>
              Weight is the square root of what rests on a package, times its thinness squared. So a heavy root that is well held gets little, and a heavy root that is barely held gets the most. Packages that share a funding page are added together, so you make one payment, not twelve. Anyone who would get less than your minimum drops out, nobody goes over your limit, and the cents always add up to the budget.
            </p>
            {example && parts && (
              <p className="worked">
                For {example.name}: √{show(example.share)} × {show(parts.score)}² = {show(example.weight)}.
              </p>
            )}
          </div>
          <div>
            <h3>What leaves your browser</h3>
            <p>
              Your file never does. If you press Ask npm, package names go to registry.npmjs.org and api.npmjs.org, and the answers are kept on this device for three days. There is no account, no tracking and no Seedora server.
              {tree?.sample && ` The sample you see first was looked up on ${date} and saved with the site, so it asks npm nothing.`}
            </p>
          </div>
          <div>
            <h3>What it cannot see</h3>
            <p>
              One publisher is not proof of trouble, and a quiet package may simply be finished. npm does not say who reviews the code, who is tired, or who already has a salary for it. Read this as a list of people to look up, not a verdict.
            </p>
          </div>
          {tree && (
            <div>
              <h3>About this tree</h3>
              <p>
                {tree.name}: {count(tree.graph.nodes.length, 'package')} from {/^[aeiou]/.test(tree.graph.format) ? 'an' : 'a'} {tree.graph.format}, {tree.graph.maxDepth === 1 ? 'one step' : `${tree.graph.maxDepth} steps`} deep. Two versions of one package are drawn as two roots and paid as one.
                {tree.graph.platformBuilds > 0 && ` ${count(tree.graph.platformBuilds, 'build')} made for a single operating system or processor ${tree.graph.platformBuilds === 1 ? 'is' : 'are'} left out, because your computer installs one or two of them at most.`}
              </p>
            </div>
          )}
        </div>
        <footer>
          <p>Seedora is open source under the MIT licence.</p>
          <p>
            <a href="https://github.com/Arrrzushi/seedora">Source on GitHub</a>
            <a href="#top">Back to the surface</a>
          </p>
        </footer>
      </div>
    </section>
  )
}
