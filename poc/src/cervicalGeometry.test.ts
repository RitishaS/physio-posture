import * as geometry from '../../shared/cervical/geometry'
import { describe, expect, it } from 'vitest'
import {
  assessments, circularMean, orientation, signedDifference, type Camera,
} from '../../shared/cervical/geometry'
import { canonicalPoint, planar, references, type Frame, type PlanarMethod } from '../../shared/cervical/planar'
import {
  buildBasis, experimentalYaw, normalize, torsoForwardComponents, validBasis, type Basis, type Vector,
} from '../../shared/cervical/experimentalYaw'

const flex = 'sitting-cervical-flexion'
const extend = 'sitting-cervical-extension'
const right = 'sitting-cervical-lateral-flexion-right'
const left = 'sitting-cervical-lateral-flexion-left'
const turnR = 'sitting-cervical-rotation-right'
const turnL = 'sitting-cervical-rotation-left'
const front = { view: 'frontal' } as const
const profile = { view: 'lateral', side: 'right' } as const
const frame = { width: 1280, height: 720, inputMirrored: false }
const pitch = { head: 'earEye', torso: 'nearSide' } as const
const roll = { head: 'ears', torso: 'shoulders' } as const
const p = (x: number, y: number) => ({ x, y })
const centre = p(.5,.5)
const c = Math.sqrt(3) / 2

function check(result: ReturnType<typeof planar>, signed: number, directional: number) {
  expect(result.status).toBe('available')
  if (result.status !== 'available') throw Error(result.status)
  expect(result.signed).toBeCloseTo(signed, 9)
  expect(result.directional).toBeCloseTo(directional, 9)
  expect(result.opposite).toBe(directional === 0 && signed !== 0)
  expect(result.validation).toBe('experimental')
  expect(result.unit).toBe('deg')
}

describe('cervical angle primitives', () => {
  it('preserves direction across the branch cut and rejects ambiguous turns', () => {
    expect(signedDifference(-179,179)).toBe(2)
    expect(signedDifference(179,-179)).toBe(-2)
    for (const angle of [180,-180,540,Infinity]) expect(signedDifference(angle,0)).toBeNull()
    expect(orientation(p(-1,-1))).toBe(-135)
    expect(orientation(p(1e-14,0))).toBeNull()
    expect(orientation(p(NaN,1))).toBeNull()
  })
  it('averages circular samples without defining a temporal calibration policy', () => {
    expect(Math.abs(circularMean([179,-179])!)).toBeCloseTo(180)
    expect(circularMean([])).toBeNull()
    expect(circularMean([0,180])).toBeNull()
    expect(circularMean([0,NaN])).toBeNull()
  })
  it('keeps all six catalogue identities and directions', () => {
    expect(Object.keys(assessments).sort()).toEqual([flex,extend,right,left,turnR,turnL].sort())
    expect(assessments[turnL]).toMatchObject({ family: 'yaw', view: 'frontal', direction: 'left' })
  })
})

describe('synthetic profile pitch', () => {
  for (const side of ['left','right'] as const) {
    for (const inputMirrored of [true,false]) {
      it(side + ' anatomical side, detector mirror=' + inputMirrored, () => {
        const camera = { view: 'lateral', side } as const
        const [ear,eye,shoulder,hip] = side === 'left' ? [7,2,11,23] : [8,5,12,24]
        const sign = (side === 'left' ? -1 : 1) * (inputMirrored ? -1 : 1)
        for (const [width,height,scale,offset] of [[1280,720,100,.4],[600,800,50,.6],[800,800,60,.5]]) {
          const f = { width, height, inputMirrored }
          const origin = p(offset,offset)
          const points = {
            [ear]: origin, [eye]: p(offset + sign*scale*c/width, offset + scale*.5/height),
            [shoulder]: origin, [hip]: p(offset,offset+.2),
          }
          check(planar(flex,camera,pitch,f,points,0),30,30)
          check(planar(extend,camera,pitch,f,points,0),30,0)
          check(planar(flex,camera,pitch,f,points,10),40,40)
          points[eye] = p(offset + sign*scale*c/width, offset - scale*.5/height)
          check(planar(extend,camera,pitch,f,points,5),-25,25)
          check(planar(flex,camera,pitch,f,points,0),-30,0)
        }
      })
    }
  }
  const points = { 8: centre, 5: p(.6,.6), 0: p(.6,.4), 12: centre, 24: p(.5,.8) }
  it('uses intrinsic dimensions and reports raw orientation separately', () => {
    const raw = planar(flex,profile,pitch,frame,points)
    expect(raw).toMatchObject({
      id: flex, family: 'pitch', camera: profile, method: 'earEye/nearSide', status: 'orientation-only',
      head: expect.closeTo(-29.35775354,6), torso: 0, relative: expect.closeTo(-29.35775354,6),
    })
    expect(raw).not.toHaveProperty('directional')
    check(planar(flex,profile,pitch,frame,points,0),29.35775354279,29.35775354279)
    check(planar(extend,profile,{ ...pitch, head: 'earNose' },frame,points,0),-29.35775354279,29.35775354279)
    check(planar(flex,profile,{ ...pitch, head: 'earMidpoint' },frame,points,0),0,0)
  })
  it('selects midpoint torso only when supplied and never substitutes landmarks', () => {
    const method = { ...pitch, torso: 'centreline' } as const
    expect(references(flex,profile,method)).toEqual({ head: [[8],[5]], torso: [[23,24],[11,12]] })
    expect(planar(flex,profile,method,frame,points,0)).toMatchObject({ reason: 'missing-landmark' })
    check(planar(flex,profile,method,frame,{ ...points, 11: centre, 23: points[24] },0),29.35775354279,29.35775354279)
    expect(planar(flex,profile,pitch,frame,{ ...points, 5: null },0)).toMatchObject({ reason: 'missing-landmark' })
  })
  it('cancels common pitch and isolates trunk inclination', () => {
    const square = { ...frame, width: 720 }
    const tilted = { ...points, 24: p(.3,.7) }
    check(planar(flex,profile,pitch,square,tilted,0),0,0)
    check(planar(extend,profile,pitch,square,{ ...tilted, 5: p(.6,.5) },0),-45,45)
  })
  it('rejects invalid camera, family, dimensions, coordinates, neutral and vectors', () => {
    for (const camera of [front,{ view: 'lateral' } as Camera]) {
      expect(planar(flex,camera,pitch,frame,points,0).status).toBe('unavailable')
    }
    for (const width of [NaN,0,-1,Infinity]) {
      expect(planar(flex,profile,pitch,{ ...frame, width },points,0)).toMatchObject({ reason: 'invalid-image-dimensions' })
    }
    for (const method of [roll, {} as PlanarMethod]) {
      expect(planar(flex,profile,method,frame,points,0)).toMatchObject({ reason: 'unsupported-method' })
    }
    for (const invalid of [{ 5: centre },{ 24: centre },{ 5: p(.5+1e-16,.5) },{ 8: p(NaN,0) },{ 12: p(0,Infinity) }]) {
      const result = planar(flex,profile,pitch,frame,{ ...points, ...invalid },0)
      expect(result.status).toBe('unavailable')
      expect(result).not.toHaveProperty('directional')
    }
    expect(planar(flex,profile,pitch,frame,points,NaN)).toMatchObject({ reason: 'invalid-neutral' })
    expect(planar(flex,profile,pitch,frame,{ ...points, 5: p(.4,.5) },0)).toMatchObject({ reason: 'ambiguous-half-turn' })
  })
})

describe('synthetic frontal roll', () => {
  const square = { ...frame, width: 720 }
  const points = {
    8: centre, 7: p(.5+.2*c,.4), 5: centre, 2: p(.5+.2*c,.6), 6: centre, 3: p(.75,.5),
    12: p(.25,.75), 11: p(.75,.75), 23: p(.75,.95), 24: p(.25,.95),
  }
  it('uses right-to-left anatomical endpoints for each explicit candidate', () => {
    check(planar(right,front,roll,square,points,5),25,25)
    check(planar(left,front,roll,square,points,0),30,0)
    const eyes = { ...roll, head: 'eyes' } as const
    check(planar(left,front,eyes,square,points,-5),-25,25)
    check(planar(right,front,eyes,square,points,0),-30,0)
    check(planar(left,front,{ ...roll, head: 'outerEyes' },square,points,0),0,0)
    expect(planar(left,front,{ ...roll, head: 'outerEyes' },square,points,180)).toMatchObject({ reason: 'ambiguous-half-turn' })
    expect(planar(turnL,front,roll,square,points,0).status).toBe('unavailable')
  })
  it('distinguishes shoulder elevation from centreline tilt and cancels shared roll', () => {
    const raised = { ...points, 11: p(.75,.25) }
    check(planar(left,front,roll,square,raised,0),-15,15)
    check(planar(right,front,{ ...roll, torso: 'centreline' },square,raised,0),30,30)
    check(planar(right,front,roll,square,{ ...raised, 7: p(.75,.25) },0),0,0)
    check(planar(right,front,roll,square,{ ...raised, 7: p(.75,.5) },0),-45,0)
  })
})

describe('isolated synthetic yaw', () => {
  const identity: Basis = { x: [1,0,0], y: [0,1,0], z: [0,0,1] }
  const points: Record<number, Vector> = {
    7: [c,0,.5], 8: [-c,0,-.5], 0: [-.5,0,c],
    11: [1,0,0], 12: [-1,0,0], 23: [1,-1,0], 24: [-1,-1,0],
  }
  it('validates unit length, orthogonality and proper handedness', () => {
    expect(normalize([3,4,0])).toEqual([.6,.8,0])
    expect(normalize([0,0,1e-14])).toBeNull()
    expect(normalize([Infinity,0,0])).toBeNull()
    expect(validBasis(identity)).toBe(true)
    for (const z of [[0,0,-1],[0,0,2],[0,1,0],[NaN,0,0]] as const) {
      expect(torsoForwardComponents({ ...identity, z },identity)).toBeNull()
      expect(torsoForwardComponents(identity,{ ...identity, z })).toBeNull()
    }
    expect(buildBasis('head',[1,0,0],[1,0,1e-14])).toBeNull()
    expect(buildBasis('torso',[1,0,0],[1,0,0])).toBeNull()
    const basis = buildBasis('head',[2,0,0],[1,0,1])!
    expect(validBasis(basis)).toBe(true)
    expect(basis.z[2]).toBeCloseTo(1)
  })
  it('uses patient-right-positive yaw, neutral and both requested directions', () => {
    check(experimentalYaw(turnR,front,points,0),30,30)
    check(experimentalYaw(turnL,front,points,5),25,0)
    const mirrored: Record<number, Vector> = { ...points, 7: [c,0,-.5], 8: [-c,0,.5], 0: [.5,0,c] }
    check(experimentalYaw(turnL,front,mirrored,-5),-25,25)
    check(experimentalYaw(turnR,front,mirrored,0),-30,0)
    expect(experimentalYaw(turnR,front,points)).toMatchObject({ status: 'orientation-only', relative: expect.closeTo(30) })
  })
  it('cancels shared yaw and preserves isolated torso rotation', () => {
    const common = { ...points, 11: points[7], 12: points[8] }
    check(experimentalYaw(turnR,front,common,0),0,0)
    check(experimentalYaw(turnL,front,{ ...common, 7: [1,0,0], 8: [-1,0,0], 0: [0,0,1] },0),-30,30)
  })
  it('projects in the tilted torso frame, invariant to translation and uniform scale', () => {
    // A 90 degree shared roll maps (x,y,z) to (-y,x,z). Camera yaw is now zero.
    const tilted: Record<number, Vector> = {
      7: [0,c,.5], 8: [0,-c,-.5], 0: [0,-.5,c],
      11: [0,1,0], 12: [0,-1,0], 23: [1,1,0], 24: [1,-1,0],
    }
    check(experimentalYaw(turnR,front,tilted,0),30,30)
    const moved: Record<number, Vector> = {}
    for (const [i,[x,y,z]] of Object.entries(tilted)) moved[Number(i)] = [5*x+3,5*y-2,5*z+4]
    check(experimentalYaw(turnR,front,moved,0),30,30)
  })
  it('rejects undefined projections, reversals, invalid or missing points and camera conflicts', () => {
    const head = { ...points, 7: identity.x, 8: [-1,0,0] as const }
    for (const [nose,reason] of [
      [[0,1,0],'undefined-yaw'], [[0,0,-1],'ambiguous-half-turn'], [[1,0,0],'invalid-basis'],
      [[NaN,1,0],'invalid-coordinates'], [null,'missing-landmark'],
    ] as const) {
      expect(experimentalYaw(turnL,front,{ ...head, 0: nose },0)).toMatchObject({ status: 'unavailable', reason })
    }
    expect(experimentalYaw(turnR,profile,points,0)).toMatchObject({ reason: 'wrong-camera-view' })
    expect(experimentalYaw(flex,front,points,0)).toMatchObject({ reason: 'unsupported-method' })
  })
})

describe('C01.2 neutral-relative fixtures in degrees', () => {
  // Rotate a horizontal facial reference and vertical torso independently.
  const sin = (angle: number) => Math.sin(angle * Math.PI / 180)
  const cos = (angle: number) => Math.cos(angle * Math.PI / 180)
  const square = { ...frame, width: 720 }
  it.each([
    [flex, 10,-20,0,30], [flex,0,-30,-10,20], [flex,0,-15,-15,0],
    [extend,8,33,0,25], [extend,0,35,10,25], [extend,0,15,15,0],
  ] as const)('%s neutral %d head %d torso %d', (id, neutral, h, t, expected) => {
    const points = {
      8: centre, 5: p(.5 + .2*cos(h), .5 - .2*sin(h)),
      12: centre, 24: p(.5 + .2*sin(t), .5 + .2*cos(t)),
    }
    check(planar(id,profile,pitch,square,points,neutral), id === flex ? expected : -expected, expected)
  })
  it.each([1,-1])('checks shared and isolated roll and yaw, direction %d', sign => {
    const id = sign === 1 ? right : left
    const end = (a: number) => p(.5 + .2*cos(a), .5 - sign*.2*sin(a))
    for (const [h,t,expected] of [[30,10,20],[15,15,0],[25,0,25]]) {
      const points = { 8: centre, 7: end(h), 12: centre, 11: end(t) }
      check(planar(id,front,roll,square,points,0),sign*expected,expected)
    }
    const axis = (a: number, d: number): Vector => [d*cos(a),0,d*sign*sin(a)]
    for (const [h,t,n,expected] of [[40,10,0,30],[25,25,0,0],[35,0,5,30],[45,0,0,45]]) {
      const points: Record<number, Vector> = {
        7: axis(h,1), 8: axis(h,-1), 0: [-sign*sin(h),0,cos(h)],
        11: axis(t,1), 12: axis(t,-1), 23: [1,-1,0], 24: [-1,-1,0],
      }
      check(experimentalYaw(sign === 1 ? turnR : turnL,front,points,sign*n),sign*expected,expected)
    }
  })
})

// Runtime boundary fixtures intentionally bypass the static parameter types.
const malformed = (input: unknown): never => input as never
const flat = { 7: p(.75,.5), 8: centre, 11: p(.75,.7), 12: p(.25,.7) }
const aligned: Record<number, Vector> = {
  0: [0,0,1], 7: [1,0,0], 8: [-1,0,0], 11: [1,0,0], 12: [-1,0,0],
  23: [1,-1,0], 24: [-1,-1,0],
}

describe('C01.3.3 yaw conditioning', () => {
  const oblique = { ...aligned, 7:[40,1,2], 8:[-40,-1,-2] } as const
  const ambiguous = {status:'unavailable', reason:'ambiguous-half-turn', validation:'experimental'}
  it('F01-R1 rejects the exact backward projection after removing the lateral component', () => {
    expect(experimentalYaw(turnR,front,{...oblique,0:[40,3,1]},0)).toMatchObject(ambiguous)
  })
  it('F01-R1 rejects the exact neutral-relative reversal', () => {
    expect(experimentalYaw(turnR,front,{...oblique,0:[40,-1,3]},180)).toMatchObject(ambiguous)
  })
  it('keeps the torso-relative half-turn under rotation, translation and scaling', () => {
    // Local lateral (k,3,4) is perpendicular to (0,4,-3).
    // Rotate both frames by 90 degrees around Y: (x,y,z) -> (z,y,-x).
    for (const k of [1,64,8192]) for (const scale of [.25,8]) {
      const at = (x:number,y:number,z:number):Vector => [7+scale*z,-2+scale*y,5-scale*x]
      const body = {7:at(k,3,4),8:at(-k,-3,-4),11:at(1,0,0),12:at(-1,0,0),
        23:at(1,-1,0),24:at(-1,-1,0)}
      for (const id of [turnL,turnR] as const) {
        expect(experimentalYaw(id,front,{...body,0:at(k,7,1)},0)).toMatchObject(ambiguous)
        expect(experimentalYaw(id,front,{...body,0:at(k,-1,7)},180)).toMatchObject(ambiguous)
      }
    }
  })
  it('resolves well-conditioned headings on either side of a reversal', () => {
    for (const sign of [1,-1]) {
      const offset = sign * 1e-9 * Math.PI / 180
      const points = {...aligned,7:[-1,0,offset],8:[1,0,-offset],0:[-offset,0,-1]} as const
      const angle = sign*(180-1e-9)
      check(experimentalYaw(sign>0?turnR:turnL,front,points,0),angle,Math.abs(angle))
    }
    check(experimentalYaw(turnL,front,aligned,0),0,0)
  })
  it('rejects collapsed bases and unresolved horizontal projections', () => {
    expect(experimentalYaw(turnL,front,{...aligned,0:[1,0,1e-14]},0)).toMatchObject({reason:'invalid-basis'})
    expect(experimentalYaw(turnR,front,{...aligned,0:[0,1,0]},0)).toMatchObject({reason:'undefined-yaw'})
    // A small orthogonal residual amplifies input rounding beyond the horizontal signal.
    expect(experimentalYaw(turnR,front,{...aligned,0:[1,1e-7,1e-17]},0)).toMatchObject({reason:'undefined-yaw'})
  })
})

describe('C01.3.2 residual regressions', () => {
  it('F01 rejects reconstructed opposite pixel vectors including the reported fixture', () => {
    for (const [width,height,x,y,d] of [[1920,1080,970,301,10],[641,479,211,70,1],[3840,2160,1701,923,83]]) {
      for (const inputMirrored of [false,true]) {
        const f = {width,height,inputMirrored}
        const pixel = (u:number,v:number) => p((inputMirrored ? width-u : u)/width,v/height)
        const points = {8:pixel(x,y),7:pixel(x+d,y+2*d),12:pixel(x+130,y+399),11:pixel(x+130-d,y+399-2*d)}
        expect(planar(right,front,roll,f,points,0)).toMatchObject({status:'unavailable',reason:'ambiguous-half-turn'})
      }
    }
  })
  it('F01 separates opposite and nearby profile vectors on both sides', () => {
    for (const side of ['left','right'] as const) for (const inputMirrored of [true,false]) {
      const camera = {view:'lateral',side} as const
      const f = {width:1920,height:1080,inputMirrored}
      for (const h of [180,179.999999999,180.000000001]) {
        const result = planar(flex,camera,pitch,f,projectedPatient(camera,f,h,0),0)
        if (h === 180) expect(result).toMatchObject({reason:'ambiguous-half-turn'})
        else expect(result).toMatchObject({status:'available',signed:expect.closeTo(h<180?h:h-360,10)})
      }
    }
  })
  it('F02 requires own entries in both indexed records and arrays', () => {
    for (const points of [flat,aligned]) {
      const run = (v:unknown) => points === flat ? planar(right,front,roll,frame,malformed(v),0)
        : experimentalYaw(turnR,front,malformed(v),0)
      const array = Object.assign([],points)
      expect(run(points).status).toBe('available')
      expect(run(array).status).toBe('available')
      const missing: Record<number,unknown> = {...points}
      delete missing[7]
      delete (array as unknown[])[7]
      for (const bad of [Object.create(points),array,missing,Object.assign(Object.create(points),missing)]) {
        expect(run(bad)).toMatchObject({status:'unavailable',reason:'missing-landmark'})
      }
    }
  })
  it('F06 reads each method field once and retains the selected calculation', () => {
    let heads=0, torsos=0
    const method = {get head(){return ++heads<=3?'ears':'earEye'},get torso(){return ++torsos<=3?'shoulders':'centreline'}}
    expect(planar(right,front,malformed(method),frame,flat,0)).toMatchObject({status:'available',method:'ears/shoulders',signed:0})
    expect([heads,torsos]).toEqual([1,1])
    const mutable = {...roll}
    const result = planar(right,front,mutable,frame,flat,0)
    Object.assign(mutable,pitch)
    expect(result).toMatchObject({method:'ears/shoulders'})
    expect(planar(right,front,mutable,frame,flat,0)).toMatchObject({reason:'unsupported-method'})
    expect(planar(flex,profile,roll,frame,flat,0)).toMatchObject({reason:'unsupported-method'})
  })
  it('F06 captures frame and camera primitives once', () => {
    let widths=0,views=0
    const f = {...frame,get width(){return ++widths===1?1280:NaN}}
    const camera = {get view(){views++;return 'frontal' as const}}
    expect(planar(right,camera,roll,f,flat,0).status).toBe('available')
    expect([widths,views]).toEqual([1,1])
  })
})

describe('C01.3.1 adversarial regressions', () => {
  it('F01 rejects opposite oblique vectors in either order, scale and mirror', () => {
    for (const inputMirrored of [false,true]) for (const k of [1,-1,16,-16]) {
      const f = { width: 1024, height: 1024, inputMirrored }
      const origin = Math.abs(k) === 1 ? 500 : 400
      const point = (d: number) => p((inputMirrored ? 1024-origin-d : origin+d)/1024, 1-(origin+4*d)/1024)
      const pts = { 7: point(-k), 8: point(0), 11: point(k), 12: point(0) }
      expect(planar(right,front,roll,f,pts,0)).toMatchObject({ status:'unavailable', reason:'ambiguous-half-turn' })
    }
  })
  it('F01 rejects independently computed half turns in neutral subtraction and yaw', () => {
    const neutral = Math.atan2(4,1)*180/Math.PI
    const f = { ...frame, width:1024, height:1024 }
    const pts = { ...flat, 7:p(511/1024,516/1024) }
    expect(planar(right,front,roll,f,pts,neutral)).toMatchObject({ reason:'ambiguous-half-turn' })
    const spatial = { ...aligned, 7:[-1,0,-4], 8:[1,0,4], 0:[4,0,-1] } as const
    expect(experimentalYaw(turnR,front,spatial,neutral)).toMatchObject({ reason:'ambiguous-half-turn' })
    for (const a of [179.999999999,180.000000001]) {
      const expected = a < 180 ? a : a-360
      expect(signedDifference(a,0)).toBeCloseTo(expected,11)
      expect(experimentalYaw(turnR,front,aligned,-a)).toMatchObject({ signed:expect.closeTo(expected,11) })
    }
  })
  it('F02 rejects unknown identity without inventing metadata', () => {
    for (const id of ['bogus','constructor',null]) {
      const result = planar(malformed(id),front,roll,frame,flat)
      expect(result.status).toBe('unavailable')
      expect(result).not.toHaveProperty('family')
      expect(experimentalYaw(malformed(id),front,aligned).status).toBe('unavailable')
      expect(references(malformed(id),front,roll)).toBeNull()
    }
  })
  it('F02 rejects invalid method containers', () => {
    for (const method of [null,undefined,{},[],{ head:['ears'], torso:'shoulders' }]) {
      expect(planar(right,front,malformed(method),frame,flat).status).toBe('unavailable')
      expect(references(right,front,malformed(method))).toBeNull()
    }
  })
  it('F02 rejects malformed 3D containers and basis objects', () => {
    for (const v of ['abc',null,{},[],[1,2],[1,2,3,4],Array(3),[0,'1',0],{ length:3 }]) {
      expect(experimentalYaw(turnR,front,{ ...aligned, 0:malformed(v) }).status).toBe('unavailable')
      expect(normalize(malformed(v))).toBeNull()
      expect(validBasis(malformed(v))).toBe(false)
      expect(torsoForwardComponents(malformed(v),malformed(v))).toBeNull()
      expect(buildBasis('head',malformed(v),[0,0,1])).toBeNull()
    }
    expect(buildBasis(malformed('other'),[1,0,0],[0,1,0])).toBeNull()
  })
  it('F02 rejects invalid cameras, frames, points, collections and neutrals', () => {
    for (const bad of [null,undefined,{},'abc',false,[],{ view:'back' },{ view:'frontal',side:'right' }]) {
      const v = malformed(bad)
      expect(planar(right,v,roll,frame,flat).status).toBe('unavailable')
      expect(experimentalYaw(turnR,v,aligned).status).toBe('unavailable')
      expect(planar(right,front,roll,v,flat).status).toBe('unavailable')
      expect(planar(right,front,roll,frame,v).status).toBe('unavailable')
      expect(experimentalYaw(turnR,front,v).status).toBe('unavailable')
      expect(canonicalPoint(v,frame,front)).toBeNull()
      expect(orientation(v)).toBeNull()
      if (bad !== undefined) expect(planar(right,front,roll,frame,flat,v).status).toBe('unavailable')
    }
    for (const height of [0,-1,Infinity,NaN,1.5]) {
      expect(planar(right,front,roll,{ ...frame,height },flat).status).toBe('unavailable')
    }
    expect(canonicalPoint(centre,malformed(null),front)).toBeNull()
    expect(canonicalPoint(centre,frame,malformed(null))).toBeNull()
    expect(signedDifference(malformed(null),0)).toBeNull()
    expect(experimentalYaw(turnR,front,aligned,Infinity).status).toBe('unavailable')
  })
  it('F03 rejects entire malformed collections before mean calculation', () => {
    for (const samples of [[null],[null,0],[null,30],[undefined],[''],['30'],[false],[true],[{}],
      Array(2),[NaN],[Infinity],null,undefined,'30',{},[Symbol()]]) {
      expect(circularMean(malformed(samples))).toBeNull()
    }
    expect(circularMean([0,0])).toBe(0)
    expect(circularMean([10,30])).toBeCloseTo(20,10)
  })
  it('F04 snapshots camera values for all three outcomes in both engines', () => {
    const camera: Camera = { view:'lateral',side:'right' }
    const frontal = { view:'frontal' } as const
    const pts = { 8:centre,5:p(.6,.5),12:centre,24:p(.5,.8) }
    const pitchResults = [planar(flex,camera,pitch,frame,pts,0),planar(flex,camera,pitch,frame,pts),
      planar(flex,camera,pitch,frame,{},0)]
    const yawResults = [experimentalYaw(turnR,frontal,aligned,0),experimentalYaw(turnR,frontal,aligned),
      experimentalYaw(turnR,frontal,{},0)]
    Object.assign(camera,{side:'left'})
    Object.assign(frontal,{view:'lateral',side:'right'})
    for (const results of [pitchResults,yawResults]) {
      expect(results.map(r=>r.status)).toEqual(['available','orientation-only','unavailable'])
      for (const result of results) {
        expect(result).toMatchObject({ camera:results===pitchResults ? profile : front })
        expect(Object.isFrozen(Reflect.get(result,'camera'))).toBe(true)
      }
    }
  })
  it('F05 reduces periods before subtraction without losing small differences', () => {
    expect(signedDifference(30,1e20)).toBe(110)
    expect(signedDifference(1e20,30)).toBe(-110)
    expect(signedDifference(Number.MAX_VALUE,-Number.MAX_VALUE)).toBe(-104)
    expect(signedDifference(-360,0)).toBe(0)
    expect(signedDifference(1e-14,0)).toBe(1e-14)
    expect(signedDifference(721,-721)).toBe(2)
  })
  it('F06 exposes no public observation builder or cross-family result path', () => {
    expect(geometry).not.toHaveProperty('observation')
    expect(planar(flex,front,malformed({head:'foo'}),frame,flat,0).status).toBe('unavailable')
    expect(planar(right,front,pitch,frame,flat,0).status).toBe('unavailable')
    expect(experimentalYaw(left,front,aligned,0).status).toBe('unavailable')
  })
})


// Independent patient-space generator. Rotate around anatomical axes first,
// then project onto the camera's image plane without using engine helpers.
function rotate(axis: 0 | 1 | 2, degrees: number, point: Vector): Vector {
  const j = (axis + 1) % 3, k = (axis + 2) % 3
  const angle = degrees * Math.PI / 180
  const cos = Math.cos(angle), sin = Math.sin(angle)
  const result: [number, number, number] = [...point]
  result[j] = cos * point[j] - sin * point[k]
  result[k] = sin * point[j] + cos * point[k]
  return result
}

function projectedPatient(camera: Camera, f: Frame, head: number, torso: number) {
  const lateral = camera.view === 'lateral'
  const gaze: Vector = !lateral ? [0,0,-1] : camera.side === 'left' ? [-1,0,0] : [1,0,0]
  const points: Record<number, ReturnType<typeof p>> = {}
  function place(index: number, v: Vector, degrees: number) {
    const [x,y,z] = rotate(lateral ? 0 : 2, degrees, v)
    // Camera right = gaze cross patient up.
    const horizontal = -gaze[2] * x + gaze[0] * z
    const u = .5 + horizontal / f.width
    points[index] = p(f.inputMirrored ? 1-u : u, .5-y/f.height)
  }
  place(0, [0,0,90], head)
  for (const [side,ear,eye,outer,shoulder,hip] of [[1,7,2,3,11,23],[-1,8,5,6,12,24]]) {
    place(ear, [70*side,0,0], head)
    place(eye, [35*side,0,50], head)
    place(outer, [45*side,0,50], head)
    place(shoulder, [150*side,0,0], torso)
    place(hip, [150*side,-220,0], torso)
  }
  return points
}

describe('independent patient-space projection matrix', () => {
  const profiles: Camera[] = [profile, { view:'lateral', side:'left' }]
  function verify(camera: Camera, method: PlanarMethod, required: number) {
    const lateral = camera.view === 'lateral'
    const ids = lateral ? [flex,extend] as const : [right,left] as const
    it(camera.view + '/' + (camera.side ?? 'front') + '/' + method.head + '/' + method.torso, () => {
      for (const inputMirrored of [true,false]) {
        const f = { width:1440, height:900, inputMirrored }
        // Head, torso, anatomical neutral, independently specified signed change.
        for (const [h,t,n,expected] of [[35,10,5,20],[-25,0,-5,-20],[0,15,0,-15],[22,22,0,0]]) {
          const points = projectedPatient(camera,f,h,t)
          const neutral = lateral ? -n : n
          const missing = { ...points }
          delete missing[required]
          for (const id of ids) {
            const requested = id === flex || id === right ? expected : -expected
            check(planar(id,camera,method,f,points,neutral),expected,Math.max(0,requested))
            expect(planar(id,camera,method,f,missing,neutral)).toMatchObject({
              status:'unavailable', reason:'missing-landmark',
            })
          }
        }
      }
    })
  }
  for (const camera of profiles) {
    for (const head of ['earEye','earNose','earMidpoint'] as const) {
      for (const torso of ['nearSide','centreline'] as const) {
        verify(camera,{ head,torso },camera.side === 'left' ? 7 : 8)
      }
    }
  }
  for (const [head,index] of [['ears',7],['eyes',2],['outerEyes',3]] as const) {
    for (const torso of ['shoulders','centreline'] as const) verify(front,{ head,torso },index)
  }

  it.each([-50,-25,0,40])('cancels non-commuting shared transforms with roll %d', rollAngle => {
    for (const yaw of [-30,15,65]) for (const tilt of [-20,20]) {
      for (const h of [-45,35]) for (const scale of [.5,7]) {
        function body(point: Vector): Vector {
          const [x,y,z] = rotate(2,rollAngle,rotate(1,yaw,rotate(0,tilt,point)))
          return [scale*x, scale*y+1, scale*z+2]
        }
        // Local roll leaves the forward vector fixed. Local pitch preserves
        // its horizontal heading, then local yaw sets that heading to h.
        const head = (point: Vector) => body(rotate(1,-h,rotate(0,18,rotate(2,13,point))))
        const points = {
          0:head([0,0,1]), 7:head([1,0,0]), 8:head([-1,0,0]),
          11:body([1,0,0]), 12:body([-1,0,0]), 23:body([1,-1,0]), 24:body([-1,-1,0]),
        }
        const result = experimentalYaw(h > 0 ? turnR : turnL,front,points,5)
        check(result,h > 0 ? 30 : -50,h > 0 ? 30 : 50)
      }
    }
  })
})
