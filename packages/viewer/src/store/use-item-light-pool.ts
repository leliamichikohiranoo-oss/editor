import {
  type AnyNodeId,
  type Interactive,
  type LightEffect,
  type SliderControl,
  sceneRegistry,
  useInteractive,
} from '@pascal-app/core'
import { type Object3D, Quaternion, Vector3 } from 'three'
import { create } from 'zustand'
import type { PooledLight } from '../systems/item-light/pooled-lights'

export type LightSource = PooledLight & {
  nodeId: AnyNodeId
  getIntensity: () => number
  isEligible: () => boolean
}

const _quaternion = new Quaternion()
const _position = new Vector3()

export function catalogLightSource(
  key: string,
  nodeId: AnyNodeId,
  effect: LightEffect,
  interactive: Interactive,
  localScale?: readonly [number, number, number],
): LightSource {
  const toggleIndex = interactive.controls.findIndex((control) => control.kind === 'toggle')
  const sliderIndex = interactive.controls.findIndex((control) => control.kind === 'slider')
  const slider = sliderIndex >= 0 ? (interactive.controls[sliderIndex] as SliderControl) : null
  return {
    key,
    nodeId,
    color: effect.color,
    distance: effect.distance ?? 0,
    spot: effect.spot,
    shadows: effect.shadows,
    glow: effect.glow,
    peak: effect.intensityRange[1],
    getWorldDirection: (out) => {
      const object = sceneRegistry.nodes.get(nodeId)
      out.set(...(effect.spot?.direction ?? [0, -1, 0])).normalize()
      if (object) out.applyQuaternion(object.getWorldQuaternion(_quaternion))
    },
    getWorldPosition: (out) => {
      const object = sceneRegistry.nodes.get(nodeId)
      if (!object) return false
      if (localScale) {
        out.set(
          effect.offset[0] * localScale[0],
          effect.offset[1] * localScale[1],
          effect.offset[2] * localScale[2],
        )
        object.localToWorld(out)
        return true
      }
      object.getWorldQuaternion(_quaternion)
      const { x, y, z } = object.getWorldPosition(_position)
      out.set(...effect.offset).applyQuaternion(_quaternion)
      out.set(out.x + x, out.y + y, out.z + z)
      return true
    },
    getIntensity: () => {
      const values = useInteractive.getState().items[nodeId]?.controlValues
      if (toggleIndex >= 0 && !values?.[toggleIndex]) return effect.intensityRange[0]
      const raw = slider ? ((values?.[sliderIndex] as number) ?? slider.min) : 1
      const fraction =
        slider && slider.max > slider.min ? (raw - slider.min) / (slider.max - slider.min) : 1
      return (
        effect.intensityRange[0] + (effect.intensityRange[1] - effect.intensityRange[0]) * fraction
      )
    },
    isEligible: () => {
      const values = useInteractive.getState().items[nodeId]?.controlValues
      return toggleIndex < 0 || Boolean(values?.[toggleIndex])
    },
  }
}

type ItemLightPoolStore = {
  registrations: Map<string, LightSource>
  bakedCanvases: Set<Object3D>
  setBakedCanvas: (scene: Object3D, active: boolean) => void
  register: (source: LightSource) => void
  unregister: (key: string) => void
}

export const useItemLightPool = create<ItemLightPoolStore>((set) => ({
  registrations: new Map(),
  bakedCanvases: new Set(),
  setBakedCanvas: (scene, active) =>
    set((state) => {
      const bakedCanvases = new Set(state.bakedCanvases)
      if (active) bakedCanvases.add(scene)
      else bakedCanvases.delete(scene)
      return { bakedCanvases }
    }),
  register: (source) =>
    set((state) => ({ registrations: new Map(state.registrations).set(source.key, source) })),
  unregister: (key) =>
    set((state) => {
      const registrations = new Map(state.registrations)
      registrations.delete(key)
      return { registrations }
    }),
}))
