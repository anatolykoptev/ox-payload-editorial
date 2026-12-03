import type React from 'react'

import { DATA_TABLE_VARIANTS, type DataTableVariant } from '../registry.js'
import {
  cellNumber,
  dataLines,
  deltaColumns,
  deltaDomain,
  deltaPercent,
  isTotalRow,
  isWideTable,
  nodeText,
  numericColumns,
  type PNode,
  parseDeltaCell,
  tableRows,
} from '../rules/postRules.js'
import { Inline, type InternalHref } from './Inline.js'

export type { DataTableVariant }

type Lines = ReturnType<typeof dataLines>
type Props = { caption?: string | null; internalHref?: InternalHref; lines?: Lines; table: PNode; variant: DataTableVariant }

/** A currency sign is a prefix (`$45`); every other unit follows its number (`45ms`). */
const withUnit = (text: string, unit: string): string => (/^[$€£]$/.test(unit) ? `${unit}${text}` : `${text}${unit}`)

/** A cell's content. The importer keeps one space of padding on each side; it is trimmed here. */
const Cell = ({ cell, internalHref }: { cell: PNode; internalHref?: InternalHref }) => {
  const para = cell.children?.[0]
  const kids = para?.children ?? []
  // Trim only the outer text nodes; an inner space between a word and a link must stay.
  const trimmed = kids.map((k, i) => {
    if (k.type !== 'text' || typeof k.text !== 'string') return k
    let text = k.text
    if (i === 0) text = text.trimStart()
    if (i === kids.length - 1) text = text.trimEnd()
    return { ...k, text }
  })
  return <Inline internalHref={internalHref} nodes={trimmed} parent={para ?? cell} />
}

const label = (caption: string | null | undefined, head: PNode[]) =>
  caption?.trim() ? caption.trim() : `Data table: ${head.map((h) => nodeText(h).trim()).join(', ')}`

/** `Note: ...` then `Source: ...` under a data block, as typed (the words are part of the line). */
const DataLines = ({ internalHref, lines }: { internalHref?: InternalHref; lines?: Lines }) =>
  lines && (lines.note || lines.source) ? (
    <div className="ed-lines">
      {[lines.note, lines.source].map(
        (line, i) =>
          line && (
            <p key={i}>
              <Inline internalHref={internalHref} nodes={line.children ?? []} parent={line} />
            </p>
          ),
      )}
    </div>
  ) : null

const Caption = ({ text }: { text?: string | null }) =>
  text?.trim() ? <figcaption className="ed-caption">{text.trim()}</figcaption> : null

/** Bar widths: each row's value over the column MAXIMUM, in percent with two decimals. */
const widths = (values: number[]) => {
  const peak = Math.max(...values)
  return values.map((v) => Number(((v / peak) * 100).toFixed(2)))
}

const Bars = ({
  caption,
  internalHref,
  lines,
  table,
}: {
  caption?: string | null
  internalHref?: InternalHref
  lines?: Lines
  table: PNode
}) => {
  const [head = [], ...body] = tableRows(table)
  const nums = numericColumns(table)
  const vcol = nums.findIndex((n, c) => c > 0 && n)
  if (vcol < 0) return null
  const values = body.map((r) => cellNumber(nodeText(r[vcol])))
  const w = widths(values)
  const peak = Math.max(...values)
  const others = head.map((_, c) => c).filter((c) => c !== 0 && c !== vcol)
  return (
    <figure className="ed-data ed-bars ed-wide">
      <Caption text={caption} />
      <table aria-label={label(caption, head)}>
        <thead className="ed-vh">
          <tr>
            {[0, vcol, ...others].map((c) => (
              <th key={c} scope="col">
                <Cell cell={head[c]!} internalHref={internalHref} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, i) => (
            <tr className={values[i] === peak ? 'ed-max' : undefined} key={i}>
              <th scope="row">
                <Cell cell={r[0]!} internalHref={internalHref} />
              </th>
              <td className="ed-bar-cell">
                <span aria-hidden="true" className="ed-bar-track">
                  <span className="ed-bar-fill" style={{ '--ed-w': `${w[i]}%` } as React.CSSProperties} />
                </span>
                <span className="ed-num">
                  <Cell cell={r[vcol]!} internalHref={internalHref} />
                </span>
              </td>
              {others.map((c) => (
                <td className="ed-bar-note" key={c}>
                  <Cell cell={r[c]!} internalHref={internalHref} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <DataLines internalHref={internalHref} lines={lines} />
    </figure>
  )
}

/** The whole table as typed: every column, the accessible content of every table variant. */
const RecordTable = ({
  caption,
  internalHref,
  mono,
  table,
}: {
  caption?: string | null
  internalHref?: InternalHref
  mono?: number | null
  table: PNode
}) => {
  const [head = [], ...body] = tableRows(table)
  // `mono` is a column set in figures although its text (`+31%`) is not a plain number: a delta column.
  const nums = numericColumns(table).map((n, c) => n || c === mono)
  return (
    <div aria-label={label(caption, head)} className="ed-scroll" role="region" tabIndex={0}>
      <table>
        <thead>
          <tr>
            {head.map((h, c) => (
              <th className={nums[c] ? 'ed-num' : undefined} key={c} scope="col">
                <Cell cell={h} internalHref={internalHref} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {body.map((r, i) => (
            <tr className={isTotalRow(r) ? 'ed-total' : undefined} key={i}>
              {r.map((cell, c) =>
                c === 0 ? (
                  <th key={c} scope="row">
                    <Cell cell={cell} internalHref={internalHref} />
                  </th>
                ) : (
                  <td className={nums[c] ? 'ed-num' : undefined} key={c}>
                    <Cell cell={cell} internalHref={internalHref} />
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/**
 * `:::delta`: before and after per row, drawn as a dot plot from the table's own numbers (CSS
 * only; positions are computed here, on the server), with the whole table under it. The plot is
 * `aria-hidden`: the table is the accessible content, so the numbers are typed once. The delta
 * column's text is printed as typed, never computed.
 */
const Delta = ({
  caption,
  internalHref,
  lines,
  table,
}: {
  caption?: string | null
  internalHref?: InternalHref
  lines?: Lines
  table: PNode
}) => {
  const [head = [], ...body] = tableRows(table)
  const { deltaCol } = deltaColumns(table)
  // One reader for the unit (`parseDeltaCell`, the write rule's): `ms` is read as seconds, so a
  // plot can never put 1.2s and 900ms on one axis as 1.2 and 900. A column that is all `ms` is
  // drawn in ms.
  const cells = body.map((r) => [parseDeltaCell(nodeText(r[1])), parseDeltaCell(nodeText(r[2]))] as const)
  const allMs = cells.every(([b, a]) => b?.raw === 'ms' && a?.raw === 'ms')
  const scale = allMs ? 1000 : 1
  const before = cells.map(([b]) => (b?.value ?? 0) * scale)
  const after = cells.map(([, a]) => (a?.value ?? 0) * scale)
  const domain = deltaDomain([...before, ...after])
  const unit = allMs ? 'ms' : (cells[0]?.[1]?.unit ?? '')
  const deltas = deltaCol === null ? [] : body.map((r) => nodeText(r[deltaCol]).trim())
  // The largest delta is also set in 600; ties keep every maximum.
  const size = deltas.map((d) => Number(d.replace('\u2212', '-').replace(/[^\d.+-]/g, '')))
  const peak = size.length ? Math.max(...size) : null
  // Endpoint values print on the first row and on the row of the largest delta only: a range plot
  // labels the ends that matter, and the table under it holds every number.
  const labelled = new Set([0, peak === null ? 0 : size.indexOf(peak)])
  return (
    <figure className="ed-data ed-delta ed-wide">
      <Caption text={caption} />
      <p aria-hidden="true" className="ed-delta-key">
        <span className="ed-dot ed-dot-before" />
        {nodeText(head[1]).trim()}
        <span className="ed-dot ed-dot-after" />
        {nodeText(head[2]).trim()}
        {deltaCol !== null && <span className="ed-delta-col-head">{nodeText(head[deltaCol]).trim()}</span>}
      </p>
      <div aria-hidden="true" className="ed-delta-plot">
        {body.map((r, i) => {
          const a = deltaPercent(before[i]!, domain)
          const b = deltaPercent(after[i]!, domain)
          return (
            <div className="ed-delta-row" key={i}>
              <span className="ed-delta-label">{nodeText(r[0]).trim()}</span>
              <span className="ed-delta-line" style={{ '--ed-a': `${a}%`, '--ed-b': `${b}%` } as React.CSSProperties}>
                {domain.ticks.map((t) => (
                  <i className="ed-delta-tick" key={t} style={{ '--ed-x': `${deltaPercent(t, domain)}%` } as React.CSSProperties} />
                ))}
                <i className="ed-delta-link" />
                <i className="ed-delta-dot ed-delta-before" />
                <i className="ed-delta-dot ed-delta-after" />
                {labelled.has(i) && (
                  <>
                    <b
                      className="ed-delta-end"
                      data-end="before"
                      data-side={a <= b ? 'l' : 'r'}
                      style={{ '--ed-p': `${a}%` } as React.CSSProperties}
                    >
                      {nodeText(r[1]).trim()}
                    </b>
                    <b
                      className="ed-delta-end"
                      data-end="after"
                      data-side={a <= b ? 'r' : 'l'}
                      style={{ '--ed-p': `${b}%` } as React.CSSProperties}
                    >
                      {nodeText(r[2]).trim()}
                    </b>
                  </>
                )}
              </span>
              <span className={['ed-delta-val', size[i] === peak ? 'ed-max' : ''].filter(Boolean).join(' ')}>{deltas[i] ?? ''}</span>
            </div>
          )
        })}
        <div className="ed-delta-axis">
          {domain.ticks.map((t) => (
            <span key={t} style={{ '--ed-x': `${deltaPercent(t, domain)}%` } as React.CSSProperties}>
              {withUnit(t.toLocaleString('en-US'), unit)}
            </span>
          ))}
        </div>
      </div>
      <RecordTable caption={caption} internalHref={internalHref} mono={deltaCol} table={table} />
      <DataLines internalHref={internalHref} lines={lines} />
    </figure>
  )
}

/** The span of a plain table: two columns stay in the text column, three or four take the wide span, five or more the full one. */
const tableSpan = (table: PNode): string =>
  isWideTable(table) ? 'ed-table ed-full' : (tableRows(table)[0]?.length ?? 0) >= 3 ? 'ed-table ed-wide' : 'ed-table ed-text'

/** One table: a bare GFM table, `:::table`, `:::compare` (class and caption differ) and `:::delta`. */
export const DataTableView: React.FC<Props> = ({ caption, internalHref, lines, table, variant }) => {
  if (variant === 'bars') return <Bars caption={caption} internalHref={internalHref} lines={lines} table={table} />
  if (variant === 'delta') return <Delta caption={caption} internalHref={internalHref} lines={lines} table={table} />
  return (
    <figure className={['ed-data', variant === 'compare' ? 'ed-compare ed-wide' : tableSpan(table)].join(' ')}>
      <Caption text={caption} />
      <RecordTable caption={caption} internalHref={internalHref} table={table} />
      <DataLines internalHref={internalHref} lines={lines} />
    </figure>
  )
}

type BlockProps = {
  content?: { root?: PNode } | null
  internalHref?: InternalHref
  title?: string | null
  variant?: DataTableVariant | null
}

export const DataTableBlock: React.FC<BlockProps> = ({ content, internalHref, title, variant }) => {
  const table = content?.root?.children?.find((n) => n.type === 'table')
  return table ? (
    <DataTableView
      caption={title}
      internalHref={internalHref}
      lines={dataLines(content?.root)}
      table={table}
      variant={variant ?? DATA_TABLE_VARIANTS[0].name}
    />
  ) : null
}
