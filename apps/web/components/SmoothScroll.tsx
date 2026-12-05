'use client'

import { ReactLenis, useLenis } from 'lenis/react'
import 'lenis/dist/lenis.css'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'

gsap.registerPlugin(ScrollTrigger)

const OPTIONS = { lerp: 0.08, wheelMultiplier: 0.9, anchors: { offset: -96 }, autoRaf: false } as const

// Lenis runs on GSAP's ticker so ScrollTrigger and smooth scroll share one clock
function Sync() {
  const lenis = useLenis(ScrollTrigger.update)
  const pathname = usePathname()
  useEffect(() => {
    if (!lenis) return
    const tick = (t: number) => lenis.raf(t * 1000)
    gsap.ticker.add(tick)
    gsap.ticker.lagSmoothing(0)
    return () => gsap.ticker.remove(tick)
  }, [lenis])
  useEffect(() => {
    lenis?.scrollTo(0, { immediate: true, force: true })
    requestAnimationFrame(() => ScrollTrigger.refresh())
  }, [pathname, lenis])
  return null
}

export default function SmoothScroll() {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => setEnabled(!window.matchMedia('(prefers-reduced-motion: reduce)').matches), [])
  return enabled ? (
    <ReactLenis root options={OPTIONS}>
      <Sync />
    </ReactLenis>
  ) : null
}
