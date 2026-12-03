import type { CSSProperties } from 'react'

/**
 * How a hero-band figure is sized so it cannot leave its cell. The cell is a size container and the stylesheet sets
 * `font-size: min(cap, 100cqi / (--ed-ch * advance))`: the widest the figure can be is the cell's own inline size, at
 * any viewport. The character count is the one thing CSS cannot know, so it is passed as `--ed-ch`.
 *
 * Past `FIGURE_MAX_CH` characters a figure stops shrinking (it would become unreadable) and wraps instead; the
 * stylesheet lets an `ed-band-fig--long` break anywhere, so it still cannot overflow.
 */
export const FIGURE_MAX_CH = 16

export type FigureFit = { ch: number; long: boolean }

export const figureFit = (value: string): FigureFit => {
  const length = Array.from(value.trim()).length
  return { ch: Math.max(1, Math.min(length, FIGURE_MAX_CH)), long: length > FIGURE_MAX_CH }
}

export const figureStyle = (fit: FigureFit): CSSProperties => ({ '--ed-ch': fit.ch }) as CSSProperties
