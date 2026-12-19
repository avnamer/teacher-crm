import { AXES } from '../lib/visitQuestions.js'

// Radar with one axis per AXES entry, 0..10. series: [{ label, scores: { axisKey: { value } }, color, dash }] — each series also
// differs by line style, not only color. An axis with no data gets no point (never drawn as 0): the outline
// is broken there and the shape is not filled.

// A small viewBox with two-line labels, so the labels stay readable when the chart is a phone's width.
const SIZE = { width: 400, height: 348 }
const CENTER = { x: 200, y: 178 }
const RADIUS = 105
// A score of 0 sits on the first ring, not in the centre: points at the centre land on each other and the
// shape of the star is hard to read. The rings are 0, 2, 4 … 10, evenly spaced.
const ZERO_RADIUS = RADIUS / 6
const LABEL_RADIUS = 142 // just outside the outer ring
const POLE_LABEL_RADIUS = 158 // the top and bottom labels sit further out, clear of their neighbours
const LINE_HEIGHT = 16
const LINE_CHARS = 14

/** Whole words, as many on a line as fit in LINE_CHARS. */
function labelLines(text) {
  return text.split(' ').reduce((lines, word) => {
    const last = lines[lines.length - 1]
    if (last && last.length + 1 + word.length <= LINE_CHARS) lines[lines.length - 1] = `${last} ${word}`
    else lines.push(word)
    return lines
  }, [])
}

function polar(index, r) {
  const angle = (Math.PI * 2 * index) / AXES.length - Math.PI / 2
  return [CENTER.x + r * Math.cos(angle), CENTER.y + r * Math.sin(angle)]
}

/** Where a score of 0..10 is drawn on an axis. */
const point = (index, value) => polar(index, ZERO_RADIUS + ((RADIUS - ZERO_RADIUS) * value) / 10)

const ring = value => AXES.map((_, i) => point(i, value).join(',')).join(' ')

export default function RadarChart({ series }) {
  return (
    <div>
      <ul className="flex flex-wrap justify-center gap-4 text-xs text-gray-600">
        {series.map(s => (
          <li key={s.label} className="flex items-center gap-1 min-w-0 break-words">
            <svg width="22" height="6" aria-hidden="true" className="shrink-0"><line x1="0" y1="3" x2="22" y2="3" stroke={s.color} strokeWidth="2.5" strokeDasharray={s.dash} /></svg>
            {s.label}
          </li>
        ))}
      </ul>
      <svg viewBox={`0 0 ${SIZE.width} ${SIZE.height}`} className="block w-full max-w-md mx-auto mt-2" role="img"
        aria-label={`כוכב: ${series.map(s => s.label).join(', ')}`}>
        <g fill="none" stroke="#e5e7eb">
          {[0, 2, 4, 6, 8, 10].map(v => <polygon key={v} points={ring(v)} />)}
          {AXES.map((a, i) => <line key={a.key} x1={CENTER.x} y1={CENTER.y} x2={point(i, 10)[0]} y2={point(i, 10)[1]} />)}
        </g>
        {series.map(s => {
          const points = AXES.map((a, i) => {
            const value = s.scores[a.key]?.value
            return value === null || value === undefined ? null : point(i, value)
          })
          const complete = points.every(Boolean)
          return (
            <g key={s.label} stroke={s.color} strokeWidth="2">
              {complete && <polygon points={points.join(' ')} fill={s.color} fillOpacity="0.08" strokeDasharray={s.dash} />}
              {!complete && points.map((p, i) => {
                const next = points[(i + 1) % points.length]
                return p && next ? <line key={i} x1={p[0]} y1={p[1]} x2={next[0]} y2={next[1]} strokeDasharray={s.dash} /> : null
              })}
              {/* Dots only on the solid series; a dashed one (previous visit, average) is just its line. */}
              {!s.dash && points.map((p, i) => (p ? <circle key={AXES[i].key} cx={p[0]} cy={p[1]} r="3.5" fill={s.color} /> : null))}
            </g>
          )
        })}
        {AXES.map((a, i) => {
          const pole = Math.abs(polar(i, 1)[0] - CENTER.x) < 0.01
          const [x, y] = polar(i, pole ? POLE_LABEL_RADIUS : LABEL_RADIUS)
          const lines = labelLines(a.short)
          // Under RTL, "start" is the right edge, so labels are simply centred on their anchor point.
          return (
            <text key={a.key} textAnchor="middle" dominantBaseline="middle" direction="rtl" fontSize="14" fill="#374151">
              {lines.map((line, n) => <tspan key={line} x={x} y={y + (n - (lines.length - 1) / 2) * LINE_HEIGHT}>{line}</tspan>)}
            </text>
          )
        })}
      </svg>
    </div>
  )
}
