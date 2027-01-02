import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import type { Block, Found as Result } from "../../../service/src/contract.ts"
import { Markdown } from "../app/markdown.tsx"
import { useAction } from "./action.ts"
import { Button, Chip, Problem, type ButtonLook } from "./button.tsx"
import { figure, host, named, pressWords, scale, type Chart } from "./found-words.ts"
import { Icon } from "./icon.tsx"
import { day, time } from "./words.ts"

type Press = (label: string, words: string, look: ButtonLook, key: string) => React.ReactNode
type Of<Is extends Block["is"]> = Extract<Block, { is: Is }>

/** A link says where it really goes, whatever it was named. */
function Source({ name, url }: { name: string; url?: string | undefined }) {
  if (!url) return <>{name}</>
  const at = host(url)
  return (
    <>
      <a href={url} target="_blank" rel="noreferrer">
        {name}
      </a>
      {!name.toLowerCase().includes(at.toLowerCase()) && ` (${at})`}
    </>
  )
}

const Heading = ({ words }: { words: string | undefined }) => (words ? <h3>{words}</h3> : null)

function Choices({ block, press, at }: { block: Of<"choices">; press: Press; at: string }) {
  return (
    <section>
      <Heading words={block.title} />
      <ul className="found-options">
        {block.options.map((option, i) => (
          <li key={i} data-best={option.best ? true : undefined}>
            <div className="found-option-head">
              <b>{option.name}</b>
              {option.price && <span className="found-price">{option.price}</span>}
            </div>
            {option.about && <p className="found-soft">{option.about}</p>}
            {option.more?.map((line, n) => (
              <p key={n} className="found-soft">
                {line}
              </p>
            ))}
            {option.url && (
              <p className="found-soft">
                <Source name={host(option.url)} url={option.url} />
              </p>
            )}
            {option.best && <Chip tone="warm">{option.best}</Chip>}
            {option.button && press(option.button, pressWords(option.button, option), option.best ? "go" : "plain", `${at}.${i}`)}
          </li>
        ))}
      </ul>
    </section>
  )
}

function Compare({ block }: { block: Of<"compare"> }) {
  return (
    <section>
      <Heading words={block.title} />
      <div className="found-wide" tabIndex={0} role="group" aria-label={block.title ?? "Comparison"}>
        <table>
          <thead>
            <tr>
              {block.columns.map((column, c) => (
                <th key={c} scope="col" data-number={column.number}>
                  {column.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r} data-best={row.best ? true : undefined}>
                <th scope="row">
                  {row.cells[0]}
                  {row.best && <span className="found-why">★ {row.best}</span>}
                </th>
                {row.cells.slice(1).map((cell, c) => (
                  <td key={c} data-number={block.columns[c + 1]?.number}>
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const HIGH = 210, TOP = 16, FOOT = 28
const LETTER = 7.6

function Plot({ block }: { block: Chart }) {
  const box = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState(600)
  const [on, setOn] = useState<number>()
  useLayoutEffect(() => {
    const element = box.current!
    const measure = () => setWide(element.clientWidth || 600)
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [])
  const { points } = block
  const { low, high, ticks } = scale(block)
  const bars = block.as === "bars"
  const last = points.at(-1)!
  const left = Math.max(...ticks.map((tick) => figure(tick, block).length)) * LETTER + 8
  const end = bars ? 4 : figure(last.value, block).length * 9 + 16
  const room = Math.max(40, wide - left - end)
  const slot = room / points.length
  const x = (i: number) => left + (bars ? slot * (i + 0.5) : 8 + (i * (room - 12)) / (points.length - 1))
  const y = (value: number) => TOP + ((high - value) / (high - low)) * (HIGH - TOP - FOOT)
  const shows = named(points.length, room, Math.max(...points.map((point) => Array.from(point.at).length)) * LETTER)
  const bar = Math.max(1, Math.min(48, slot - 2))
  const read = on === undefined ? undefined : points[on]
  function move(event: PointerEvent) {
    const from = event.clientX - box.current!.getBoundingClientRect().left
    let near = 0
    points.forEach((_, i) => Math.abs(x(i) - from) < Math.abs(x(near) - from) && (near = i))
    setOn(near)
  }
  function key(event: KeyboardEvent) {
    const from = on ?? points.length - 1
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: points.length - 1 }[event.key]
    if (event.key === "Escape") setOn(undefined)
    if (to === undefined) return
    event.preventDefault()
    setOn(Math.max(0, Math.min(points.length - 1, to)))
  }
  const words = `${block.title ?? "Chart"}: from ${figure(points[0]!.value, block)} at ${points[0]!.at} to ${figure(last.value, block)} at ${last.at}. Arrow keys read each one.`
  return (
    <div className="found-chart" ref={box}>
      <svg width="100%" height={HIGH} role="img" aria-label={words} tabIndex={0} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setOn(undefined)} onKeyDown={key} onFocus={() => setOn((was) => was ?? points.length - 1)} onBlur={() => setOn(undefined)}>
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="found-grid" x1={left} x2={left + room} y1={y(tick)} y2={y(tick)} />
            <text x={0} y={y(tick) + 4}>
              {figure(tick, block)}
            </text>
          </g>
        ))}
        {bars ? (
          points.map((point, i) => {
            const nought = y(0), top = y(point.value), high = Math.abs(nought - top), r = Math.min(4, high, bar / 2), up = point.value >= 0 ? -1 : 1
            return <path key={i} className="found-bar" data-on={on === i || undefined} d={`M${x(i) - bar / 2} ${nought}V${nought + up * (high - r)}q0 ${up * r} ${r} ${up * r}H${x(i) + bar / 2 - r}q${r} 0 ${r} ${-up * r}V${nought}Z`} />
          })
        ) : (
          <>
            {on !== undefined && <line className="found-cross" x1={x(on)} x2={x(on)} y1={TOP} y2={HIGH - FOOT} />}
            <polyline className="found-line" points={points.map((point, i) => `${x(i)},${y(point.value)}`).join(" ")} />
            <circle className="found-dot" cx={x(points.length - 1)} cy={y(last.value)} r={5} />
            {on !== undefined && <circle className="found-dot" cx={x(on)} cy={y(points[on]!.value)} r={5} />}
            <text className="found-end" x={x(points.length - 1) + 11} y={y(last.value) + 5}>
              {figure(last.value, block)}
            </text>
          </>
        )}
        {points.map((point, i) =>
          shows(i) ? (
            <text key={i} x={x(i)} y={HIGH - 6} textAnchor={!bars && i === 0 ? "start" : "middle"}>
              {point.at}
            </text>
          ) : null,
        )}
      </svg>
      {read && (
        <div className="found-tip" style={{ left: `clamp(4rem, ${x(on!)}px, 100% - 4rem)` }}>
          {read.at} · {figure(read.value, block)}
        </div>
      )}
      <p className="hidden" aria-live="polite">
        {read && `${read.at}: ${figure(read.value, block)}`}
      </p>
    </div>
  )
}

function Charted({ block }: { block: Chart }) {
  return (
    <section>
      <Heading words={block.title} />
      <Plot block={block} />
      {block.more && <p className="found-more">{block.more}</p>}
      <details>
        <summary>See the numbers</summary>
        <table className="found-numbers">
          <tbody>
            {block.points.map((point, i) => (
              <tr key={i}>
                <th scope="row">{point.at}</th>
                <td data-number>{figure(point.value, block)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}

function Piece({ block, press, at, theirs }: { block: Block; press: Press; at: string; theirs: boolean }) {
  switch (block.is) {
    case "choices":
      return <Choices block={block} press={press} at={at} />
    case "answer":
      return (
        <section>
          {block.of && <p className="found-soft">{block.of}</p>}
          <p className="found-answer" data-long={block.value.length > 24 || undefined}>
            {block.value}
          </p>
          {block.more && <p className="found-more">{block.more}</p>}
        </section>
      )
    case "compare":
      return <Compare block={block} />
    case "chart":
      return <Charted block={block} />
    case "receipt":
      return (
        <section className="found-receipt">
          <Chip tone="good">
            <Icon name="check" size={16} />
            {block.state}
          </Chip>
          {block.rows.length > 0 && (
            <dl>
              {block.rows.map((row, i) => (
                <div key={i}>
                  <dt>{row.name}</dt>
                  <dd>{row.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      )
    case "list":
      return (
        <section>
          <Heading words={block.title} />
          <ul className="found-list">
            {block.items.map((item, i) => (
              <li key={i}>
                <div>
                  <b>{item.title}</b>
                  {(item.about || item.from) && <span className="found-soft">{[item.about, item.from].filter(Boolean).join(" · ")}</span>}
                  {item.url && (
                    <span className="found-soft">
                      <Source name={host(item.url)} url={item.url} />
                    </span>
                  )}
                </div>
                {item.button && press(item.button, pressWords(item.button, { name: item.title, about: item.about }), "plain", `${at}.${i}`)}
              </li>
            ))}
          </ul>
        </section>
      )
    case "words":
      return <Markdown text={block.words} theirs={theirs} />
    default:
      return null
  }
}

/** A finished job's result as its AI laid it out. "went" is what Pact itself knows was paid or sent. */
export function Found({ found, went, theirs = false, onPress }: { found: Result; went?: string | undefined; theirs?: boolean; onPress: (words: string) => unknown }) {
  const { busy, why, run } = useAction()
  const [pressed, setPressed] = useState("")
  const press: Press = (label, words, look, key) => (
    <Button
      key={key}
      look={look}
      busy={busy && pressed === key}
      aria-disabled={busy}
      onClick={() => {
        if (busy) return
        setPressed(key)
        void run(() => onPress(words))
      }}
    >
      {label}
    </Button>
  )
  // The one gold button of a result is on the choice it would pick. Without one, on the first of several next steps.
  const decided = found.blocks.some((block) => block.is === "choices" || block.is === "receipt")
  const first = found.blocks.findIndex((block) => block.is === "buttons")
  const checked = `${day(found.at) === "Today" ? "" : `${day(found.at)}, `}${time(found.at)}`
  return (
    <div className="result-blocks">
      {went && <p className="found-went">{went}</p>}
      {found.blocks.map((block, i) =>
        block.is === "buttons" ? (
          <div key={i} className="found-acts">
            {block.buttons.map((label, n) => press(label, pressWords(label), !decided && i === first && n === 0 && block.buttons.length > 1 ? "go" : "plain", `${i}.${n}`))}
          </div>
        ) : (
          <Piece key={i} block={block} press={press} at={String(i)} theirs={theirs} />
        ),
      )}
      <p className="found-from found-soft">
        {found.from ? (
          <>
            From{" "}
            {found.from.map((source, i) => (
              <span key={i}>
                {i > 0 && ", "}
                <Source {...source} />
              </span>
            ))}
            , checked {checked}
          </>
        ) : (
          `Checked ${checked}`
        )}
      </p>
      <Problem why={why} />
    </div>
  )
}
