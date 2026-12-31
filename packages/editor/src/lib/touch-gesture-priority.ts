import type { Mode } from '../store/use-editor'

/**
 * Whether the editor — rather than the camera — owns a one-finger touch drag.
 *
 * On touch there is exactly one pointer, so the camera and the editor cannot both
 * have it: `custom-camera-controls` maps one finger to `TOUCH_ROTATE` by default
 * (orbiting a phone with one thumb is the common case) and to `NONE` while an
 * editor gesture is live, which lets the tool's own pointer handlers through.
 * Two fingers always pinch and three always orbit, so the camera is never
 * unreachable — that is what makes yielding one finger safe.
 *
 * Sculpting draws with the drag, so it claims one finger although it arms no
 * tool. Painting does so only while a region is drawn (`paintRegion`): a whole
 * surface is painted by a tap, and with one finger taken a tablet could not turn
 * the house to reach a floor behind its walls.
 *
 * `activeGesture` is the OR of the transient signals the component already reads
 * (an armed tool, a moving node, an endpoint reshape, a handle drag, marquee
 * box-select); they stay in the component because each is its own subscription.
 */
export function editorOwnsOneFingerDrag(args: {
  mode: Mode
  activeGesture: boolean
  paintRegion: boolean
}): boolean {
  return args.activeGesture || args.mode === 'terrain-sculpt' || args.paintRegion
}
