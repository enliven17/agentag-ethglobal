'use client'

import { useRef } from 'react'
import { gsap } from 'gsap'
import { useGSAP } from '@gsap/react'

// Every route change re-mounts the template, so each screen opens with the same soft rise.
export default function Template({ children }: { children: React.ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  useGSAP(() => {
    gsap.fromTo(root.current, { opacity: 0, y: 24, filter: 'blur(8px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.8, ease: 'expo.out', clearProps: 'filter,transform' })
  })
  return <div ref={root}>{children}</div>
}
