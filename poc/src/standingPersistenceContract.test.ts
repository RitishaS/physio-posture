import { expect, it } from 'vitest'
import manifest from '../../backend/app/schemas/standing_measurements_v1.json'
import { standingDisplayCatalogue, type StandingView } from '../../shared/standing/observations'

it('pins all 26 physical channels and shared aliases in catalogue order', () => {
  expect(Object.values(manifest).map(rows => rows.length)).toEqual([8, 8, 5, 5])
  for (const view of Object.keys(manifest) as StandingView[]) {
    const rows = standingDisplayCatalogue(view)
    expect(manifest[view].map(({ label: _label, ...identity }) => identity)).toEqual(rows.map(row => ({
      observation_id: row.observationId, shared_observation_ids: row.sharedObservationIds,
      side: row.side, proxy: row.proxy, method: row.method, unit: row.unit,
    })))
    for (const row of rows) expect(row).toMatchObject({
      projection: 'image-plane', interpretation: 'geometric-proxy', validationStatus: 'unvalidated',
    })
  }
})
