'use client'
import { useEffect } from 'react'

/**
 * Marks the contents link of the section in view (`aria-current="true"` on the link of the last h2 above 30% of the
 * viewport). An IntersectionObserver wakes it; no scroll listener, no progress bar, no entrance motion. Renders
 * nothing: the lists are server-rendered, so the page works without this.
 */
export function ContentsObserver() {
  useEffect(() => {
    const links = new Map([...document.querySelectorAll<HTMLAnchorElement>('.ed-toc a')].map((a) => [a.hash.slice(1), a]))
    if (!links.size || !('IntersectionObserver' in window)) return
    const heads = [...document.querySelectorAll<HTMLElement>('.ed-body h2[id]')]
    const set = (id: string | null) => {
      for (const [k, a] of links) {
        if (k === id) a.setAttribute('aria-current', 'true')
        else a.removeAttribute('aria-current')
      }
    }
    const io = new IntersectionObserver(
      () => {
        const line = window.innerHeight * 0.3
        let current: string | null = null
        for (const h of heads) if (h.getBoundingClientRect().top <= line) current = h.id
        set(current)
      },
      { rootMargin: '0px 0px -70% 0px', threshold: [0, 1] },
    )
    for (const h of heads) io.observe(h)
    return () => io.disconnect()
  }, [])
  return null
}
