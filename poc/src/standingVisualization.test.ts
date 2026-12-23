import { expect, it } from 'vitest'
import { measureStandingObservations, standingDisplayCatalogue, type StandingView } from '../../shared/standing/observations'
import { channelKey, standingDrawings } from '../../shared/pose/standingVisualization'

const size = { width: 640, height: 480 }
function fixture() {
  const points = Array.from({ length: 33 }, (_, i) => ({
    x: (i % 2 ? .2 : .65) + i * .002, y: .02 + i * .028, visibility: 1,
  }))
  return points
}

function draw(view: StandingView, points = fixture()) {
  const rows = standingDisplayCatalogue(view)
  const observations = measureStandingObservations(view, size, points, rows.map(row => row.observationId))
  const frame = { view, size, observations, isCurrent: () => true }
  return standingDrawings(frame, points, rows.map(channelKey))
}

for (const view of ['anterior', 'posterior', 'left-lateral', 'right-lateral'] as const) {
  for (const row of standingDisplayCatalogue(view)) {
    it('maps ' + channelKey(row) + ' to the approved anatomical rays and value', () => {
      const p = fixture()
      const before = structuredClone(p)
      const drawings = draw(view, p)
      expect(drawings).toHaveLength(view.endsWith('lateral') ? 5 : 8)
      const drawing = drawings.find(d => d.key === channelKey(row))!
      const value = measureStandingObservations(view, size, p).find(o => channelKey(o) === drawing.key)!.value
      expect(drawing.degrees).toBe(value)
      const i = row.side === 'right' ? 1 : 0
      const anchor = (n: number) => row.side === 'bilateral' ?
        { x: (p[n].x + p[n+1].x) / 2, y: (p[n].y + p[n+1].y) / 2 } : p[n+i]
      const rays = {
        shoulder: ['horizontal', p[11], p[12]],
        hip: ['horizontal', p[23], p[24]],
        'hip-shoulder': ['vertical', anchor(23), anchor(11)],
        'shoulder-ear': ['vertical', anchor(11), anchor(7)],
        'ankle-knee': ['vertical', p[27+i], p[25+i]],
        'hip-knee-ankle': ['continuation', p[25+i], p[27+i], p[23+i]],
        'knee-ankle-foot-index': ['included', p[27+i], p[31+i], p[25+i]],
      }[row.proxy]
      expect([drawing.reference, drawing.vertex, drawing.end, drawing.proximal]).toEqual(
        [rays[0], rays[1], rays[2], rays[3]])
      expect(p).toEqual(before)
    })
  }
}

it('does not substitute a unilateral landmark for a failed pair', () => {
  const p = fixture()
  p[11].visibility = .6
  expect(draw('anterior', p)).toHaveLength(5)
  expect(draw('right-lateral', p)).toHaveLength(5)
  expect(draw('left-lateral', p)).toHaveLength(3)
  p[25].x = -1
  expect(draw('left-lateral', p)).toEqual([])
})
