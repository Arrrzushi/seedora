import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { Holding } from '../engine/plan.ts'
import { count, percent } from '../engine/words.ts'
import { FileIcon, SearchIcon, Seed } from './icons.tsx'
import { OpenFile } from './OpenFile.tsx'
import type { Tree } from './useTree.ts'

interface Props {
  tree: Tree | null
  holdings: Holding[]
  reading: boolean
  onOpen: (files: Iterable<File>) => void
  onVisit: (node: number) => void
}

/** Appears once the soil line has passed the top of the screen. */
export function Bar({ tree, holdings, onOpen, onVisit }: Props) {
  const [under, setUnder] = useState(false)
  const mark = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => setUnder(entry!.boundingClientRect.top < 0 && !entry!.isIntersecting))
    watch.observe(mark.current!)
    return () => watch.disconnect()
  }, [])

  return (
    <>
      <div ref={mark} className="bar-mark" />
      <div className="bar" data-shown={under} inert={!under} data-solid="">
        <a className="wordmark" href="#top" aria-label="Seedora, back to the top">
          <Seed size={22} />
          <span>Seedora</span>
        </a>
        {tree && (
          <p className="bar-tree">
            {tree.name}, {count(tree.graph.nodes.length, 'package')}
          </p>
        )}
        <Search holdings={holdings} onVisit={onVisit} />
        <OpenFile className="bar-open" onOpen={onOpen}>
          <FileIcon />
          <span>Open a lockfile</span>
        </OpenFile>
      </div>
    </>
  )
}

function Search({ holdings, onVisit }: { holdings: Holding[]; onVisit: (node: number) => void }) {
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  const found = useMemo(() => {
    const want = text.trim().toLowerCase()
    if (want === '') return []
    return holdings
      .filter((item) => item.name.toLowerCase().includes(want))
      .sort((a, b) => Number(b.name === want) - Number(a.name === want) || Number(b.name.startsWith(want)) - Number(a.name.startsWith(want)) || b.load - a.load)
      .slice(0, 7)
  }, [holdings, text])

  const choose = (item: Holding | undefined) => {
    if (!item) return
    setOpen(false)
    setText('')
    onVisit(item.nodes[0]!)
  }
  const listed = open && text.trim() !== ''

  return (
    <div
      className="search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <SearchIcon />
      <input
        type="text"
        role="combobox"
        aria-label="Find a package"
        placeholder="Find a package…"
        aria-expanded={listed}
        aria-controls={id}
        aria-autocomplete="list"
        aria-activedescendant={listed && found[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setText(event.target.value)
          setActive(0)
          setOpen(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const step = event.key === 'ArrowDown' ? 1 : -1
            if (found.length > 0) setActive((active + step + found.length) % found.length)
          } else if (event.key === 'Enter') choose(found[active])
          else if (event.key === 'Escape') {
            event.stopPropagation()
            if (text === '') event.currentTarget.blur()
            setText('')
          }
        }}
      />
      {listed && (
        <ul id={id} role="listbox" aria-label="Packages">
          {found.map((item, i) => (
            <li
              key={item.name}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerDown={(event) => event.preventDefault()}
              onPointerMove={() => setActive(i)}
              onClick={() => choose(item)}
            >
              <span>{item.name}</span>
              <small>{item.load === 0 ? 'only your app' : `${percent(item.share)} rests on it`}</small>
            </li>
          ))}
          {found.length === 0 && <li className="none">No package here has that in its name.</li>}
        </ul>
      )}
    </div>
  )
}
