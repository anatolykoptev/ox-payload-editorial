'use client'
import { Highlight, type PrismTheme } from 'prism-react-renderer'
import React, { useEffect, useRef, useState } from 'react'

type Props = {
  code: string
  language?: string
}

/**
 * Three tones, no hue: default ink, comments and shell prompts in ink-mute, keywords in ink-strong
 * at 500. Colours are the `--ed-*` tokens, so the theme is whatever the site maps them to.
 */
const inkTheme: PrismTheme = {
  plain: { color: 'var(--ed-ink)' },
  styles: [
    { types: ['comment', 'prolog', 'doctype', 'cdata'], style: { color: 'var(--ed-ink-mute)' } },
    {
      types: ['keyword', 'builtin', 'atrule', 'boolean', 'important', 'tag', 'selector'],
      style: { color: 'var(--ed-ink-strong)', fontWeight: '500' },
    },
  ],
}

type CopyState = 'idle' | 'copied' | 'failed'
const LABEL: Record<CopyState, string> = { copied: 'Copied', failed: 'Copy failed', idle: 'Copy' }

export const Code: React.FC<Props> = ({ code, language = '' }) => {
  const [state, setState] = useState<CopyState>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  if (!code) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setState('copied')
    } catch {
      setState('failed')
    }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 1600)
  }

  return (
    <figure className="ed-code ed-wide">
      <figcaption>
        <span>{language || 'text'}</span>
        {/* The result is announced in the button's own label: no toast. */}
        <button aria-live="polite" data-copy onClick={copy} type="button">
          {LABEL[state]}
        </button>
      </figcaption>
      <Highlight code={code} language={language || 'text'} theme={inkTheme}>
        {({ getTokenProps, tokens }) => (
          <pre tabIndex={0}>
            <code>
              {tokens.map((line, i) => {
                // A shell prompt (`$ `) is muted like a comment.
                const prompt = line[0]?.content.startsWith('$ ')
                return (
                  <React.Fragment key={i}>
                    {line.map((token, key) => {
                      const props = getTokenProps({ token })
                      if (prompt && key === 0) {
                        return (
                          <React.Fragment key={key}>
                            <span style={{ color: 'var(--ed-ink-mute)' }}>$ </span>
                            <span {...props}>{token.content.slice(2)}</span>
                          </React.Fragment>
                        )
                      }
                      return <span key={key} {...props} />
                    })}
                    {i < tokens.length - 1 ? '\n' : null}
                  </React.Fragment>
                )
              })}
            </code>
          </pre>
        )}
      </Highlight>
    </figure>
  )
}
