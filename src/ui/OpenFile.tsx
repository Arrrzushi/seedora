import { useId, type ReactNode } from 'react'

/** A file input that looks like a button. It is a real input, so keyboards and screen readers just work. */
export function OpenFile({ children, className, onOpen }: { children: ReactNode; className: string; onOpen: (files: Iterable<File>) => void }) {
  const id = useId()
  return (
    <span className="open-file">
      <input
        id={id}
        type="file"
        multiple
        accept=".json,.yaml,.yml,.lock,application/json"
        onChange={(event) => {
          onOpen([...(event.target.files ?? [])])
          // Lets the same file be chosen twice in a row.
          event.target.value = ''
        }}
      />
      <label htmlFor={id} className={className}>
        {children}
      </label>
    </span>
  )
}
