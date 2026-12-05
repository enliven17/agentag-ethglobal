'use client'

import { useEffect, useState } from 'react'
import clsx from 'clsx'

export type DocGroup = { group: string; items: { id: string; title: string }[] }

// Sidebar that follows the reader: the section nearest the top of the screen is highlighted
export function DocsNav({ groups }: { groups: DocGroup[] }) {
  const ids = groups.flatMap((g) => g.items.map((i) => i.id))
  const [active, setActive] = useState(ids[0])

  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0]
        if (top) setActive(top.target.id)
      },
      { rootMargin: '-96px 0px -65% 0px' },
    )
    ids.forEach((id) => {
      const el = document.getElementById(id)
      if (el) io.observe(el)
    })
    return () => io.disconnect()
  }, [ids.join()])

  return (
    <nav aria-label="Docs" className="space-y-7">
      {groups.map((g) => (
        <div key={g.group}>
          <p className="px-3 text-[13px] font-medium text-ink-3">{g.group}</p>
          <ul className="mt-2 space-y-0.5">
            {g.items.map((i) => (
              <li key={i.id}>
                <a
                  href={`#${i.id}`}
                  className={clsx('px px-sm block px-3 py-2 text-[15px] transition-colors duration-300', active === i.id ? 'bg-white/10 text-white' : 'text-ink-2 hover:bg-white/5 hover:text-white')}
                >
                  {i.title}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  )
}
