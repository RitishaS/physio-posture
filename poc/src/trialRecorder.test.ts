import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createTrialRecorder, downloadTrialCsv, escapeCsvCell, testIds, validateTrialMetadata } from './trialRecorder'

const metadata = {
  trialId: ' t001 ', volunteerCode: 'v001', testId: 'B01', movementCase: 'neutral_standing', cameraView: 'front',
}
const configuration = { model: 'full', delegate: 'GPU', method: 'image' } as const
const available = { status: 'available', degrees: 0, quality: { status: 'passed', minimumVisibility: 0.9 } } as const
const measurements = [
  available,
  { status: 'unavailable', reason: 'visibility-below-threshold',
    quality: { status: 'failed', reason: 'visibility-below-threshold', minimumVisibility: 0.52 } },
  { status: 'unavailable', reason: 'missing-world-landmarks', quality: available.quality },
  { status: 'unavailable', reason: 'missing-visibility',
    quality: { status: 'failed', reason: 'missing-visibility', minimumVisibility: undefined } },
  available,
  available,
] as const

describe('local trial recorder', () => {
  let now: number
  let recorder: ReturnType<typeof createTrialRecorder>
  const onBoundary = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    now = 1_000
    onBoundary.mockClear()
    recorder = createTrialRecorder(() => now, onBoundary)
  })

  afterEach(() => {
    recorder.clear()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  function start() {
    expect(recorder.start(metadata, configuration, true)).toBeUndefined()
    return recorder.activeToken()
  }

  function rows() {
    return recorder.exportCsv()!.csv.trimEnd().split('\r\n').map((line) => line.split(','))
  }

  it('requires explicit start, a known ready delegate, camera and valid metadata', () => {
    recorder.record(undefined, now, 5, measurements)
    expect(recorder.snapshot().status).toBe('idle')
    expect(recorder.start(metadata, undefined, true)).toBeDefined()
    expect(recorder.start(metadata, configuration, false)).toBeDefined()
    expect(recorder.start({ ...metadata, trialId: '' }, configuration, true)).toBeDefined()
    start()
    expect(recorder.start(metadata, configuration, true)).toContain('Clear')
    expect(recorder.exportCsv()).toBeUndefined()
    recorder.stop('manual')
    recorder.stop('camera_stopped')
    expect(recorder.snapshot()).toMatchObject({ status: 'stopped', stopReason: 'manual', rowCount: 1 })
    expect(recorder.exportCsv()).toBeUndefined()
  })

  it.each([
    { trialId: '=HYPERLINK' }, { trialId: 'PatientName' }, { volunteerCode: 'V-001' },
    { volunteerCode: 'Jane Doe' }, { testId: 'B15' }, { testId: '' },
    { movementCase: 'free text' }, { cameraView: '' }, { cameraView: '+formula' },
  ])('rejects uncontrolled metadata %j', (override) => {
    expect(validateTrialMetadata({ ...metadata, ...override })).toBeDefined()
  })

  it('has the 49 protocol IDs and accepts the last ID in each section', () => {
    expect(new Set(testIds).size).toBe(49)
    for (const testId of ['A06', 'B14', 'C08', 'D13', 'E08']) {
      expect(validateTrialMetadata({ ...metadata, testId })).toBeUndefined()
    }
  })

  it('records actual same-frame measurements in occupied buckets with the fixed schema', () => {
    const token = start()
    const results = Object.assign([...measurements], { landmarks: ['private'], video: 'private' })
    recorder.record(token, 1_015, 4.5, results)
    recorder.record(token, 1_099, Number.NaN, undefined)
    recorder.record(token, 1_100, 0, undefined)
    recorder.record(token, 1_390, -1, [{ ...available, degrees: 35 }, ...measurements.slice(1)])
    now = 1_490
    recorder.stop('manual')
    const [header, ...data] = rows()
    expect(header.join(',')).toBe('record_type,trial_id,test_id,volunteer_code,elapsed_ms,frame_id,movement_case,camera_view,model,delegate,measurement_method,joint_id,angle_deg,quality_status,unavailable_reason,minimum_landmark_visibility,inference_duration_ms,stop_reason')
    expect(data.every((row) => row.length === header.length)).toBe(true)
    const frames = data.filter((row) => row[0] === 'frame')
    expect(frames.map((row) => [row[4], row[5], row[13], row[16]])).toEqual([
      ['15', '1', 'pose', '4.5'], ['99', '2', 'no_pose', ''], ['100', '3', 'no_pose', '0'], ['390', '4', 'pose', ''],
    ])
    const samples = data.filter((row) => row[0] === 'measurement')
    expect(samples).toHaveLength(18)
    expect(samples.map((row) => row[5])).toEqual([
      ...Array(6).fill('1'), ...Array(6).fill('3'), ...Array(6).fill('4'),
    ])
    expect(samples.slice(0, 4).map((row) => row.slice(11, 17))).toEqual([
      ['leftShoulder', '0', 'available', '', '0.9', ''],
      ['rightShoulder', '', 'unavailable', 'visibility-below-threshold', '0.52', ''],
      ['leftElbow', '', 'unavailable', 'missing-world-landmarks', '0.9', ''],
      ['rightElbow', '', 'unavailable', 'missing-visibility', '', ''],
    ])
    expect(samples.slice(6, 12).every((row) => row[4] === '100' &&
      row.slice(12, 17).join(',') === ',unavailable,no_pose,,')).toBe(true)
    expect(samples[12].slice(4, 6)).toEqual(['390', '4'])
    expect(samples[12][12]).toBe('35')
    expect(data.at(-1)).toEqual([
      'trial_end', 'T001', 'B01', 'V001', '490', '', 'neutral_standing', 'front',
      'full', 'GPU', 'image', '', '', '', '', '', '', 'manual',
    ])
    expect(recorder.exportCsv()).toMatchObject({ filename: 'trial-T001.csv' })
    expect(recorder.exportCsv()!.csv).not.toMatch(/private|,landmarks,|,video,|,image_data,/)
  })

  it('freezes metadata and configuration and rejects callbacks from stopped or discarded trials', () => {
    const input = { ...metadata }
    const config = { ...configuration, delegate: 'CPU' as 'CPU' | 'GPU' }
    recorder.start(input, config, true)
    const old = recorder.activeToken()
    input.trialId = 'T999'
    config.delegate = 'GPU'
    recorder.record(old, now, 2, undefined)
    recorder.stop('configuration_changed')
    recorder.record(old, now, 2, undefined)
    expect(rows()[1].slice(1, 3)).toEqual(['T001', 'B01'])
    expect(rows()[1][9]).toBe('CPU')
    expect(recorder.snapshot().frameCount).toBe(1)
    recorder.clear()
    expect(recorder.exportCsv()).toBeUndefined()
    const current = start()
    recorder.record(old, now, 2, undefined)
    recorder.record(current, now - 1, 2, undefined)
    expect(recorder.snapshot().rowCount).toBe(0)
    recorder.record(current, now, 2, undefined)
    expect(recorder.snapshot().frameCount).toBe(1)
  })

  it('expires a stalled trial using the independent deadline timer', () => {
    const token = start()
    recorder.record(token, now, 5, undefined)
    now += 179_999
    vi.advanceTimersByTime(179_999)
    expect(recorder.snapshot().status).toBe('recording')
    now += 5_000
    vi.advanceTimersByTime(1)
    expect(onBoundary).toHaveBeenCalledOnce()
    expect(recorder.snapshot()).toMatchObject({ elapsedMs: 180_000, stopReason: 'duration_limit', frameCount: 1 })
    expect(rows().at(-1)?.[4]).toBe('180000')
    expect(vi.getTimerCount()).toBe(0)
  })

  it('rejects a completion at the deadline before a throttled timer runs', () => {
    const token = start()
    now += 180_000
    recorder.record(token, now, 2, measurements)
    expect(recorder.snapshot()).toMatchObject({ rowCount: 1, frameCount: 0, stopReason: 'duration_limit' })
  })

  it.each([{ count: 29_986, exact: true }, { count: 29_992, exact: false }])(
    'preserves whole groups at capacity (%j)', ({ count, exact }) => {
      const token = start()
      for (let index = 0; index < count; index += 1) recorder.record(token, now, 1, undefined)
      now += 100
      recorder.record(token, now, 1, measurements)
      expect(recorder.snapshot()).toMatchObject({
        frameCount: count + Number(exact), rowCount: count + 7 + (exact ? 7 : 0), stopReason: 'row_limit',
      })
      expect(recorder.exportCsv()!.csv.split('\r\n').filter((line) => line.startsWith('measurement,')))
        .toHaveLength(exact ? 12 : 6)
      expect(recorder.snapshot().rowCount === 30_000).toBe(exact)
      expect(onBoundary).toHaveBeenCalledOnce()
    },
  )

  it('quotes special characters and neutralizes spreadsheet formulas', () => {
    expect(escapeCsvCell('first,"second"\r\nthird')).toBe('"first,""second""\r\nthird"')
    for (const value of ['=1+1', '+1', '-1', '@SUM(A1)', '  =1', '\t1']) {
      expect(escapeCsvCell(value)).toBe("'" + value)
    }
    expect(escapeCsvCell(0)).toBe('0')
  })

  it('downloads the Blob locally and revokes its temporary URL', async () => {
    const link = { click: vi.fn(), remove: vi.fn(), href: '', download: '' }
    const append = vi.fn()
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:trial')
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
    vi.stubGlobal('document', { createElement: () => link, body: { append } })
    downloadTrialCsv({ filename: 'trial-T001.csv', csv: 'data\r\n' })
    expect(append).toHaveBeenCalledWith(link)
    expect(link).toMatchObject({ href: 'blob:trial', download: 'trial-T001.csv' })
    expect(link.click).toHaveBeenCalledOnce()
    expect(link.remove).toHaveBeenCalledOnce()
    expect(await (create.mock.calls[0][0] as Blob).text()).toBe('data\r\n')
    expect(revoke).not.toHaveBeenCalled()
    vi.runOnlyPendingTimers()
    expect(revoke).toHaveBeenCalledWith('blob:trial')
  })
})
