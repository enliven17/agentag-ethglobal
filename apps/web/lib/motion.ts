'use client'

import { gsap } from 'gsap'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import { useGSAP } from '@gsap/react'

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP)
// mobile address bars resize the viewport while scrolling; re-measuring pins on each one makes them jump
ScrollTrigger.config({ ignoreMobileResize: true })

export const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches

// resolves once the splash has opened, so the hero intro can start right behind it
let resolveSplash: () => void = () => {}
export const splashDone = typeof window === 'undefined' ? Promise.resolve() : new Promise<void>((r) => (resolveSplash = r))
export const markSplashDone = () => resolveSplash()

export { gsap, ScrollTrigger, SplitText, useGSAP }
