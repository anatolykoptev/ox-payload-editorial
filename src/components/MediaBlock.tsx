import type React from 'react'

/** What a figure needs from a media document: the shape Payload's `media` collection already has. */
export type MediaDoc = {
  alt?: null | string
  /** A site's media caption may be rich text (an object): only a string is printed. */
  caption?: unknown
  height?: null | number
  id?: number | string
  mimeType?: null | string
  url?: null | string
  width?: null | number
}

/**
 * A figure: an image with its caption. Used by the `mediaBlock` block (a populated media document) and by the body's
 * `![alt](media:ID "Caption")` uploads. Server component; a site that wants `next/image` renders its own and keeps
 * the `ed-figure` class. Nothing for a missing document, a document with no URL or one that is not an image.
 */
export const Figure: React.FC<{ alt?: string; caption?: string; className?: string; doc?: MediaDoc | null }> = ({
  alt,
  caption,
  className,
  doc,
}) => {
  if (!doc?.url || !doc.mimeType?.startsWith('image/')) return null
  // A string only: a rich-text caption (a Lexical object) is not a React child and would throw.
  const text = caption ?? (typeof doc.caption === 'string' ? doc.caption : undefined)
  return (
    <figure className={['ed-figure', className].filter(Boolean).join(' ')}>
      {/* biome-ignore lint/performance/noImgElement: a package component cannot assume next/image */}
      <img alt={alt ?? doc.alt ?? ''} height={doc.height ?? undefined} loading="lazy" src={doc.url} width={doc.width ?? undefined} />
      {text && <figcaption>{text}</figcaption>}
    </figure>
  )
}

/** The `mediaBlock` block's renderer: `media` is the populated upload (a bare id renders nothing; resolve it first). */
export const MediaBlockView: React.FC<{ className?: string; media?: MediaDoc | number | string | null }> = ({ className, media }) =>
  media && typeof media === 'object' ? <Figure className={className ?? 'ed-wide'} doc={media} /> : null
