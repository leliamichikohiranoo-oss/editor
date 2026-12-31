import type { LightEffect } from '@pascal-app/core'
import { useItemLightPool } from '@pascal-app/viewer'
import { Color, type Mesh, type MeshStandardMaterial, Vector3 } from 'three'
import { materialColor, mix, positionWorld, smoothstep, uniform, vec3 } from 'three/tsl'
import type { Node } from 'three/webgpu'

export type BodyGlowEffect = LightEffect & { bodyGlow: number }

/** What a part right at the bulb gives off, per unit of the light's own intensity. */
const GAIN = 0.4
/** How much of the light's plain colour shows whatever the part is painted, as a lit bulb's does. */
const BULB = 0.15

/**
 * Makes the parts of an item near its light shine with it, fading out with distance: a lamp's
 * shade glows and its foot does not. `lightKey` names the light in the pool, which knows where it
 * is and how strong. Returns what frees the materials it made, once the meshes have others.
 */
export function glowAround(
  meshes: readonly Mesh[],
  lightKey: string,
  effect: BodyGlowEffect,
): () => void {
  const light = () => useItemLightPool.getState().registrations.get(lightKey)
  const at = new Vector3()
  const bulb = uniform(new Vector3()).onRenderUpdate(() => {
    light()?.getWorldPosition(at)
    return at
  })
  const level = uniform(0).onRenderUpdate(() => {
    const source = light()
    return source?.isEligible() ? source.getIntensity() * GAIN : 0
  })
  const near = smoothstep(effect.bodyGlow, 0, positionWorld.distance(bulb))
  const paint = mix(materialColor as unknown as Node<'vec3'>, vec3(1), BULB)
  const emissiveNode = paint.mul(uniform(new Color(effect.color))).mul(near.mul(level))

  const made: MeshStandardMaterial[] = []
  const glowing = (material: Mesh['material'] & { emissive?: Color }) => {
    if (Array.isArray(material) || !material.emissive) return material
    const clone = Object.assign(material.clone() as MeshStandardMaterial, { emissiveNode })
    clone.userData = { ...clone.userData, __pascalCachedMaterial: false }
    made.push(clone)
    return clone
  }
  for (const mesh of meshes)
    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((material) => glowing(material) as MeshStandardMaterial)
      : glowing(mesh.material)
  return () => {
    for (const material of made) material.dispose()
  }
}
