import type { ReactNode } from 'react'

/** Every mark on the site is drawn here, with the same round, slightly uneven line. */
function Icon({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  )
}

export const CloseIcon = () => (
  <Icon>
    <path d="M4.6 4.9c3.3 3 7 6.7 10.8 10.4M15.5 4.5C12 8 8.3 11.8 4.5 15.6" />
  </Icon>
)
export const SearchIcon = () => (
  <Icon>
    <path d="M8.7 3.3c3 0 5.3 2.3 5.3 5.2S11.7 14 8.7 14s-5.4-2.5-5.4-5.5 2.5-5.2 5.4-5.2ZM12.7 12.7c1.4 1.2 2.7 2.6 4 4" />
  </Icon>
)
export const FileIcon = () => (
  <Icon>
    <path d="M5 2.9c2.2-.2 4.4-.1 6.5 0 1.3 1.2 2.5 2.5 3.6 3.9.1 3.4.1 6.9-.1 10.3-3.3.2-6.7.2-10 0C4.8 12.4 4.8 7.6 5 2.9Z" />
    <path d="M11.3 3.1c0 1.3 0 2.6.1 3.9 1.2.1 2.4.1 3.6 0" />
  </Icon>
)
export const LinkOutIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M8.3 4.9c-1.5 0-2.7 0-3.8.2-.2 3.4-.2 6.8 0 10.3 3.5.2 6.9.2 10.4 0 .2-1.2.2-2.5.2-3.8M11.4 3.8c1.6-.1 3.2-.1 4.9 0 .1 1.7.1 3.3 0 4.9M15.9 4.2c-2.3 2.2-4.6 4.5-6.8 6.9" />
  </Icon>
)

/** The wordmark's seed, split by its first root. */
export const Seed = ({ size = 26 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true">
    <path d="M13.2 2.2c4.6 1.3 7.3 4.5 7.2 8.6-.1 3.7-2.6 6.5-6.7 7-4.7.4-8-2.2-8.1-6.3C5.5 7.3 8.7 3.5 13.2 2.2Z" fill="currentColor" />
    <path d="M13.5 17.3c-.5 1.8.6 2.9 0 4.5-.2.7-.6 1.3-1.2 1.9M13.6 20.4c.9.7 1.9 1 2.9 1" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M12.7 6.4c-.8 2.7-.7 5.6.4 8.5" fill="none" stroke="var(--on-seed, #c9dde4)" strokeWidth="1.3" strokeLinecap="round" />
  </svg>
)

const ROOT = 'M1 10.5C8 9.5 12 10.5 18 9.8c4-.6 6-4.6 12-4.8 7-.2 10 3.9 16 4.7 4 .5 9-.4 16 .6-7 .6-12 .2-16 .9-6 1.1-9 4.6-16 4.5-6-.1-8-4.2-12-4.7-6-.6-10 .2-17-.5Z'
const PINCHED = 'M1 10.5c6-1 8 .4 12-.5 3-.8 4-3.6 8-3.8 3-.1 3 2.8 6 2.9 3 0 3-3.6 8-3.8 5-.1 5 3.6 8 4.1 6 .9 12-.2 19 1-7 .5-13 .1-19 1-3 .6-3 3.8-8 3.7-5 0-5-3.4-8-3.4s-3 2.6-6 2.5c-4-.1-5-2.9-8-3.2-4-.5-6 .2-12-.5Z'

/** The three things a root can tell you, drawn the way the canvas draws them. */
export function RootSwatch({ kind }: { kind: 'heavy' | 'thin' | 'funded' }) {
  const fill = { heavy: '#ecdfce', thin: '#d07f4e', funded: '#93e03f' }[kind]
  return (
    <svg className="swatch" width="64" height="21" viewBox="0 0 64 21" aria-hidden="true">
      <path d={kind === 'thin' ? PINCHED : ROOT} fill={fill} />
      {kind === 'thin' && <path d="M18.5 7.5c.6 1.7.3 3.4.6 5M34 6c.8 2 .2 4 .9 6.5M38.5 7.2c-.4 1.6.4 3.2 0 5" stroke="#4a2415" strokeWidth="1" fill="none" strokeLinecap="round" />}
    </svg>
  )
}
