# Client-provided range of motion reference values

- **Source** — Client-provided Physiopedia screenshots.
- **Date received** — 10 December 2026.
- **Status** — Client-provided reference values. Formal clinical approval pending.
- **Intended use** — Future movement catalogue, biomechanics, assessment, and reporting modules.

## Upper limb

| Joint | Movement | Reference value |
|---|---|---|
| Shoulder | Flexion | 180° |
| Shoulder | Extension | 40–60° |
| Shoulder | Abduction | 160–180° |
| Shoulder | Adduction | 30° |
| Shoulder | Internal rotation | 70° |
| Shoulder | External rotation | 90° |
| Shoulder | Horizontal abduction | Varies by age and sex |
| Elbow | Flexion | 140–150° |
| Elbow | Extension | 0° |
| Forearm | Pronation | 80–90° |
| Forearm | Supination | 80–90° |
| Wrist | Flexion | 60–80° |
| Wrist | Extension | 60–70° |
| Wrist | Radial deviation | 20° |
| Wrist | Ulnar deviation | 30° |

## Spine

| Region | Movement | Reference value |
|---|---|---|
| Cervical spine | Flexion | 45° |
| Cervical spine | Extension | 45° |
| Cervical spine | Lateral flexion (each side) | 45° |
| Cervical spine | Rotation (each side) | 80° |
| Thoracolumbar spine | Flexion | 90° |
| Thoracolumbar spine | Extension | 30° |
| Thoracolumbar spine | Lateral flexion (each side) | 30° |
| Thoracolumbar spine | Rotation (each side) | 30° |

## Lower limb

| Joint | Movement | Reference value |
|---|---|---|
| Hip | Flexion | 120° |
| Hip | Extension | 20° |
| Hip | Abduction | 40° |
| Hip | Adduction | 20° |
| Hip | Internal rotation | 45° |
| Hip | External rotation | 45° |
| Knee | Flexion | 135° |
| Knee | Extension | 0° |
| Ankle | Dorsiflexion | 20° |
| Ankle | Plantarflexion | 50° |

## Source limitations

- The upper and lower limb values are AAOS reference values reported in the supplementary material of Botman et al., as described in the supplied screenshots. They are not population-derived normal averages.
- The spinal values are reference limits defined for VA compensation purposes. The supplied reference treats the thoracolumbar spine as a single segment.
- ROM may vary with age, sex, anatomical reference, and measurement technique.
- Numerical ranges must not automatically be interpreted as statistical normal ranges or diagnostic thresholds.
- The exact Physiopedia article URL and verification against the primary sources remain pending.

## Geometric angles and clinical ROM

The Phase 0 prototype reports experimental geometric joint angles. Clinical ROM requires movement-specific anatomical references, a defined neutral position, a measurement plane, and a validated protocol.

A straight elbow may produce a geometric included angle of 180°, while clinical elbow flexion is 0°. For an appropriate idealized flexion measurement, subtracting the geometric included angle from 180° can express flexion from straight. This conversion must not be generalized to other movements.

## Clinical approval checklist

- [ ] Verify the reference sources.
- [ ] Obtain physiotherapist approval of the reference values.
- [ ] Define active versus passive ROM.
- [ ] Approve the measurement protocol for each movement.
- [ ] Define the neutral starting position.
- [ ] Define camera positioning and the measurement plane.
- [ ] Specify the anatomical landmarks and calculation method.
- [ ] Define patient-specific reference targets.
- [ ] Specify acceptable measurement error.
- [ ] Validate against an appropriate reference measurement method.
- [ ] Approve scoring and interpretation rules.
- [ ] Verify technical feasibility for each movement.

## Future implementation mapping

- **Phase 0** — Technical feasibility and measurement validation.
- **Phase 4** — Movement catalogue and reference data.
- **Phase 6** — Movement-specific biomechanics.
- **Phase 7** — Guided assessment.
- **Phase 8** — Approved comparison and scoring.
- **Phase 9** — Clinical review and reporting.
