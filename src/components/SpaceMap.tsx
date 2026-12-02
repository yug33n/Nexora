import { useRef, useState } from 'react'
import type { PointerEvent, WheelEvent } from 'react'
import type { Space } from '../types'
import '../map-styles.css'

const clamp = (value: number) => Math.min(2.5, Math.max(0.5, value))

export function SpaceMap({ spaces, openSpace }: { spaces: Space[]; openSpace: (space: Space) => void }) {
  const [view, setView] = useState({ x: 0, y: 0, zoom: 1 })
  const drag = useRef<{ id: number; x: number; y: number } | null>(null)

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

  // Space records do not contain relationships; edges must not be invented.
  const columns = Math.max(1, Math.ceil(Math.sqrt(spaces.length)))
  const rows = Math.ceil(spaces.length / columns)
  const width = Math.max(360, columns * 170 + 80)
  const height = Math.max(320, rows * 120 + 80)

  return <div className="space-graph">
    <div className="space-graph-controls" aria-label="Масштаб графа">
      <button type="button" aria-label="Уменьшить масштаб" onClick={() => setView((current) => ({ ...current, zoom: clamp(current.zoom / 1.2) }))}>−</button>
      <span>{Math.round(view.zoom * 100)}%</span>
      <button type="button" aria-label="Увеличить масштаб" onClick={() => setView((current) => ({ ...current, zoom: clamp(current.zoom * 1.2) }))}>+</button>
      <button type="button" aria-label="Сбросить положение и масштаб" onClick={() => setView({ x: 0, y: 0, zoom: 1 })}>Сброс</button>
    </div>
    <div className="space-graph-viewport" role="group" aria-label="Граф пространств. Перетаскивайте полотно для перемещения; используйте колесо или кнопки для масштаба."
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel}>
      <div className="space-graph-canvas" style={{ width, height, transform: `translate(calc(-50% + ${view.x}px), calc(-50% + ${view.y}px)) scale(${view.zoom})` }}>
        {spaces.map((space, index) => <button key={space.id} type="button" className={`space-graph-node map-tone-${index % 4}`}
          style={{ left: 40 + (index % columns) * 170, top: 40 + Math.floor(index / columns) * 120 }}
          onClick={() => openSpace(space)} title={space.name}>
          <span className="space-graph-dot" aria-hidden="true" /><span>{space.name}</span>
        </button>)}
      </div>
    </div>
  </div>
}
