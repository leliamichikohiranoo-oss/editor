import { describe, expect, test } from 'bun:test'
import type { Mode } from '../store/use-editor'
import { editorOwnsOneFingerDrag } from './touch-gesture-priority'

/**
 * One finger on a touch screen is one pointer, so the camera and the editor
 * cannot both have it. These lock which side wins, because the failure is silent:
 * the loser's handlers simply never fire.
 */
describe('editorOwnsOneFingerDrag', () => {
  const ALL_MODES: Mode[] = [
    'select',
    'edit',
    'delete',
    'build',
    'material-paint',
    'terrain-sculpt',
  ]

  test('the camera keeps one finger when nothing is going on', () => {
    expect(
      editorOwnsOneFingerDrag({ mode: 'select', activeGesture: false, paintRegion: false }),
    ).toBe(false)
  })

  test('sculpting claims it with no transient gesture at all', () => {
    // A brush mode arms nothing that the transient terms can see, so before this the camera
    // orbited under a one-finger sculpt drag.
    const idle = { activeGesture: false, paintRegion: false }
    expect(editorOwnsOneFingerDrag({ mode: 'terrain-sculpt', ...idle })).toBe(true)
  })

  test('painting claims it only while a region is drawn', () => {
    const paint = { mode: 'material-paint' as const, activeGesture: false }
    expect(editorOwnsOneFingerDrag({ ...paint, paintRegion: false })).toBe(false)
    expect(editorOwnsOneFingerDrag({ ...paint, paintRegion: true })).toBe(true)
  })

  test('a live gesture claims it in every mode', () => {
    for (const mode of ALL_MODES) {
      expect(editorOwnsOneFingerDrag({ mode, activeGesture: true, paintRegion: false })).toBe(true)
    }
  })

  test('every mode but sculpting leaves it to the camera when idle', () => {
    const idle = ALL_MODES.filter(
      (mode) => !editorOwnsOneFingerDrag({ mode, activeGesture: false, paintRegion: false }),
    )
    expect(idle).toEqual(['select', 'edit', 'delete', 'build', 'material-paint'])
  })
})
