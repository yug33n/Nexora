import { useRef, useState } from 'react'
import type { PointerEvent, WheelEvent } from 'react'
import type { Space } from '../types'
import '../map-styles.css'

const clamp = (value: number) => Math.min(2.5, Math.max(0.5, value))
const colors = ['#82c7ff', '#c0a0ff', '#6edfc1', '#f1cc79']

function layout(count: number) {
  const rings = Math.ceil(count / 6)
  const radius = count <= 3 ? 125 : count === 4 ? 160 : 195
  const extent = radius + Math.max(0, rings - 1) * 145
  const size = extent * 2 + 170
  const center = size / 2
  const nodes = Array.from({ length: count }, (_, index) => {
    const ring = Math.floor(index / 6)
    const start = ring * 6
    const inRing = Math.min(6, count - start)
    const angle = -Math.PI / 2 + (2 * Math.PI * (index - start)) / inRing
    const distance = radius + ring * 145
    return { x: center + Math.cos(angle) * distance, y: center + Math.sin(angle) * distance }
  })
  return { size, center, nodes }
}

export function SpaceMap({ spaces, openSpace }: { spaces: Space[]; openSpace: (space: Space) => void }) {
  const [view, setView] = useState({ x: 0, y: 0, zoom: 0.8 })
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)
  const { size, center, nodes } = layout(spaces.length)

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current
    if (!active || active.id !== event.pointerId) return
    const dx = event.clientX - active.x
    const dy = event.clientY - active.y
    drag.current = { id: active.id, x: event.clientX, y: event.clientY }
    setView((current) => ({ ...current, x: current.x + dx, y: current.y + dy }))
  }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.id !== event.pointerId) return
    drag.current = null
    event.currentTarget.releasePointerCapture(event.pointerId)
  }
  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault()
    setView((current) => ({ ...current, zoom: clamp(current.zoom * (event.deltaY < 0 ? 1.1 : 1 / 1.1)) }))
  }

  return <div className="space-graph">
    <div className="space-graph-controls" aria-label="Масштаб графа">
      <button type="button" aria-label="Уменьшить масштаб" onClick={() => setView((current) => ({ ...current, zoom: clamp(current.zoom / 1.2) }))}>−</button>
      <span>{Math.round(view.zoom * 100)}%</span>
      <button type="button" aria-label="Увеличить масштаб" onClick={() => setView((current) => ({ ...current, zoom: clamp(current.zoom * 1.2) }))}>+</button>
      <button type="button" aria-label="Сбросить положение и масштаб" onClick={() => setView({ x: 0, y: 0, zoom: 0.8 })}>Сброс</button>
    </div>
    <div className="space-graph-viewport" role="group" aria-label="Граф пространств. Все пространства связаны с Nexora. Перетаскивайте полотно для перемещения; используйте колесо или кнопки для масштаба."
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel}>
      <div className="space-graph-canvas" style={{ width: size, height: size, transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px)) scale(${view.zoom})` }}>
        <svg className="space-graph-edges" width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          {nodes.map((node, index) => <line key={spaces[index].id} x1={center} y1={center} x2={node.x} y2={node.y}
            stroke={colors[index % colors.length]} strokeWidth="2" strokeOpacity="0.7" />)}
        </svg>
        <div className="space-graph-core" style={{ left: center, top: center }} aria-label="Nexora — центр карты">
          <span className="space-graph-core-mark">N</span><strong>Nexora</strong>
        </div>
        {spaces.map((space, index) => <button key={space.id} type="button" className={`space-graph-node map-tone-${index % 4}${nodes[index].y < center ? ' map-label-above' : ''}`}
          style={{ left: nodes[index].x, top: nodes[index].y }}
          onClick={() => openSpace(space)} title={space.name}>
          <span className="space-graph-dot" aria-hidden="true" /><span>{space.name}</span>
        </button>)}
      </div>
    </div>
  </div>
}
