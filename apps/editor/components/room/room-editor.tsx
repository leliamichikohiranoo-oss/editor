'use client'

import {
  emitter,
  initSpaceDetectionSync,
  initSpatialGridSync,
  spatialGridManager,
  useScene,
} from '@pascal-app/core'
import {
  applySceneGraphToEditor,
  runRedo,
  runUndo,
  type SaveStatus,
  type SceneGraph,
  type SnapshotCameraData,
  useAutoSave,
  useEditor,
} from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import {
  Copy,
  House,
  ImagePlus,
  Maximize,
  PaintRoller,
  Redo2,
  RotateCcw,
  RotateCw,
  Ruler,
  SlidersHorizontal,
  Sofa,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import type { SceneMeta } from '@/components/scene-loader'
import { useLocalArtifactStore } from '@/lib/local-artifact-store'
import {
  isPlaced,
  type Room,
  type RoomSize,
  readRoom,
  type SceneNodes,
  sizeOf,
} from '@/lib/room/geometry'
import {
  buildStarterRoom,
  duplicateItem,
  removePlaced,
  resizePlaced,
  turnItem,
} from '@/lib/room/room-edits'
import { formatSize, type LengthUnit } from '@/lib/room/units'
import { useRoomSave } from '@/lib/room/use-room-save'
import { IconButton, LengthCard } from './controls'
import { UNIT_KEY } from './new-room'
import { FurniturePanel, PaintPanel, PhotoPanel, RoomPanel } from './panels'
import { RoomStage, type StageHandle } from './stage'
import './room.css'

const PANELS = [
  { id: 'room', label: 'Room', title: 'Room', icon: Ruler },
  { id: 'furniture', label: 'Furniture', title: 'Furniture', icon: Sofa },
  { id: 'photo', label: 'Photo', title: 'Add from a photo', icon: ImagePlus },
  { id: 'paint', label: 'Paint', title: 'Walls and floor', icon: PaintRoller },
] as const
type PanelId = (typeof PANELS)[number]['id']

const SAVE_TEXT: Record<SaveStatus, string> = {
  idle: 'Saved',
  saved: 'Saved',
  pending: 'Saving…',
  saving: 'Saving…',
  paused: 'Saving…',
  error: 'Not saved. Trying again…',
}

const isUpright = () => window.matchMedia('(orientation: portrait), (max-width: 760px)').matches

export function RoomEditor({
  initialScene,
  meta,
  starterSize,
}: {
  initialScene: SceneGraph
  meta: SceneMeta
  /** The inside measurements of the room to build when there is none yet. */
  starterSize: RoomSize
}) {
  const stage = useRef<StageHandle>(null)
  const initialNodes = useRef<SceneNodes>({})
  const starterSizeRef = useRef(starterSize)
  const [loaded, setLoaded] = useState(false)
  const [panel, setPanel] = useState<PanelId | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [unit, setUnit] = useState<LengthUnit>('cm')
  const { name, rename, save, conflict } = useRoomSave(meta)
  useLocalArtifactStore()
  const { beginSceneLoad, completeSceneLoad } = useAutoSave({
    onSaveSerialized: save,
    onSaveStatusChange: setStatus,
  })

  useEffect(() => {
    if (localStorage.getItem(UNIT_KEY) === 'in') setUnit('in')
  }, [])
  const changeUnit = useCallback((next: LengthUnit) => {
    setUnit(next)
    localStorage.setItem(UNIT_KEY, next)
  }, [])

  useEffect(() => {
    beginSceneLoad()
    const stops = [initSpatialGridSync(), initSpaceDetectionSync(useScene, useEditor)]
    useScene.getState().unloadScene()
    applySceneGraphToEditor(initialScene)
    const viewer = useViewer.getState()
    viewer.setProjectId(meta.id)
    viewer.resetSelection()
    viewer.setCameraMode('perspective')
    viewer.setWallMode('up')
    viewer.setEdges('off')
    completeSceneLoad()
    initialNodes.current = useScene.getState().nodes
    if (!readRoom(initialNodes.current)) buildStarterRoom(starterSizeRef.current)
    setLoaded(true)
    if (!isUpright()) setPanel('room')
    return () => {
      for (const stop of stops) stop?.()
      spatialGridManager.clear()
      useScene.getState().unloadScene()
      viewer.setProjectId(null)
    }
  }, [meta.id, initialScene, beginSceneLoad, completeSceneLoad])

  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => setMessage(null), 6000)
    return () => clearTimeout(timer)
  }, [message])

  const nodes = useScene((state) => state.nodes)
  // The picture on the home page, taken once the room has been left alone for a moment.
  useEffect(() => {
    if (!loaded || nodes === initialNodes.current) return
    const timer = setTimeout(
      () =>
        emitter.emit('camera-controls:generate-thumbnail', {
          projectId: meta.id,
          cameraPose: stage.current?.picturePose(),
          standardSize: { w: 960, h: 720 },
        }),
      3000,
    )
    return () => clearTimeout(timer)
  }, [loaded, nodes, meta.id])
  const room = useMemo(() => (loaded ? readRoom(nodes) : null), [loaded, nodes])

  const select = useCallback((id: string | null) => {
    setSelected(id)
    // On an upright screen the sheet and the picked thing's card would cover the room together.
    if (id && isUpright()) setPanel(null)
  }, [])
  const openPanel = (id: PanelId) => {
    setPanel((now) => (now === id ? null : id))
    if (isUpright()) setSelected(null)
  }
  const saveThumbnail = useCallback(
    (blob: Blob, camera: SnapshotCameraData) => {
      if (camera.requestId || camera.captureMode) return
      void fetch(`/api/scenes/${meta.id}/thumbnail`, {
        method: 'POST',
        headers: { 'Content-Type': 'image/webp' },
        body: blob,
      }).catch(() => {})
    },
    [meta.id],
  )

  const current = PANELS.find((entry) => entry.id === panel)
  const panelProps = room && {
    room,
    unit,
    facingWall: () => stage.current?.facingWall(),
    onAdded: select,
    onMessage: setMessage,
  }

  return (
    <div className="room-ui room-editor" data-panel={panel ?? undefined}>
      <main aria-label="Room" className="room-stage">
        {room && (
          <RoomStage
            handle={stage}
            onSelect={select}
            onThumbnail={saveThumbnail}
            room={room}
            sceneId={meta.id}
            selectedId={selected}
          />
        )}
      </main>

      <header className="room-top">
        <div className="glass room-title">
          <NameField name={name} onRename={rename} />
          <p aria-live="polite">
            {room && `${formatSize([room.width, room.length], unit)} · `}
            {SAVE_TEXT[status]}
          </p>
        </div>
        <History onFit={() => stage.current?.resetView()} />
      </header>

      <nav aria-label="Tools" className="glass room-rail">
        <Link className="room-tab" href="/">
          <House aria-hidden size={24} /> Rooms
        </Link>
        {PANELS.map(({ id, label, icon: Icon }) => (
          <button
            aria-pressed={panel === id}
            className="room-tab"
            key={id}
            onClick={() => openPanel(id)}
            type="button"
          >
            <Icon aria-hidden size={24} /> {label}
          </button>
        ))}
        <span className="room-rail-spacer" />
        {/* A full page load: the two editors keep the scene in the same place. */}
        <a className="room-tab" href={`/project/${meta.id}/advanced`}>
          <SlidersHorizontal aria-hidden size={24} /> Full editor
        </a>
      </nav>

      {current && panelProps && (
        <section aria-label={current.title} className="glass room-panel" key={current.id}>
          <div className="room-panel-head">
            <h2>{current.title}</h2>
            <IconButton className="filled" label="Close" onClick={() => setPanel(null)}>
              <X aria-hidden size={20} />
            </IconButton>
          </div>
          <div className="room-panel-body">
            {current.id === 'room' && <RoomPanel {...panelProps} onUnitChange={changeUnit} />}
            {current.id === 'furniture' && <FurniturePanel {...panelProps} />}
            {current.id === 'photo' && <PhotoPanel {...panelProps} />}
            {current.id === 'paint' && <PaintPanel room={panelProps.room} />}
          </div>
        </section>
      )}

      {room && selected && (
        <SelectionCard
          id={selected}
          onMessage={setMessage}
          onSelect={setSelected}
          room={room}
          unit={unit}
        />
      )}

      {conflict ? (
        <div className="glass toast" role="alert">
          This room was changed on another device.
          <button className="button" onClick={() => window.location.reload()} type="button">
            Show latest
          </button>
        </div>
      ) : (
        message && (
          <div className="glass toast" role="status">
            {message}
          </div>
        )
      )}
    </div>
  )
}

function NameField({ name, onRename }: { name: string; onRename: (name: string) => void }) {
  const [text, setText] = useState(name)
  useEffect(() => setText(name), [name])
  return (
    <input
      aria-label="Room name"
      enterKeyHint="done"
      maxLength={80}
      onBlur={() => {
        const next = text.trim()
        if (next && next !== name) onRename(next)
        else setText(name)
      }}
      onChange={(event) => setText(event.target.value)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
      value={text}
    />
  )
}

function History({ onFit }: { onFit: () => void }) {
  const canUndo = useStore(useScene.temporal, (state) => state.pastStates.length > 0)
  const canRedo = useStore(useScene.temporal, (state) => state.futureStates.length > 0)
  return (
    <div className="glass room-pill">
      <IconButton disabled={!canUndo} label="Undo" onClick={() => runUndo()}>
        <Undo2 aria-hidden size={21} />
      </IconButton>
      <IconButton disabled={!canRedo} label="Redo" onClick={() => runRedo()}>
        <Redo2 aria-hidden size={21} />
      </IconButton>
      <IconButton label="Show the whole room" onClick={onFit}>
        <Maximize aria-hidden size={20} />
      </IconButton>
    </div>
  )
}

const TURN = Math.PI / 4

function SelectionCard({
  id,
  room,
  unit,
  onSelect,
  onMessage,
}: {
  id: string
  room: Room
  unit: LengthUnit
  onSelect: (id: string | null) => void
  onMessage: (message: string) => void
}) {
  const node = useScene((state) => state.nodes[id as never])
  const present = isPlaced(node, room)
  useEffect(() => {
    if (!present) onSelect(null)
  }, [present, onSelect])
  if (!isPlaced(node, room)) return null

  const [width, height, depth] = sizeOf(node)
  const isItem = node.type === 'item'
  const flat = isItem && node.asset.tags?.some((tag) => tag === 'poster' || tag === 'curtain')
  const rug = isItem && node.asset.tags?.includes('rug')
  const resize = (size: [number, number, number]) => {
    if (resizePlaced(room, node, size)) return true
    onMessage(`That does not fit on this wall next to what is already there.`)
    return false
  }
  const title = isItem ? node.name || node.asset.name : node.type === 'door' ? 'Door' : 'Window'
  return (
    <div className="selection">
      <section aria-label={title} className="glass selection-card">
        <div className="selection-head">
          <h2>{title}</h2>
          {isItem && !node.asset.attachTo && (
            <>
              <IconButton
                label="Turn left"
                onClick={() => turnItem(room, node, node.rotation[1] + TURN)}
              >
                <RotateCcw aria-hidden size={20} />
              </IconButton>
              <IconButton
                label="Turn right"
                onClick={() => turnItem(room, node, node.rotation[1] - TURN)}
              >
                <RotateCw aria-hidden size={20} />
              </IconButton>
            </>
          )}
          {isItem && (
            <IconButton label="Duplicate" onClick={() => onSelect(duplicateItem(room, node))}>
              <Copy aria-hidden size={20} />
            </IconButton>
          )}
          <IconButton className="danger" label="Remove" onClick={() => removePlaced(node.id)}>
            <Trash2 aria-hidden size={20} />
          </IconButton>
          <IconButton className="filled" label="Done" onClick={() => onSelect(null)}>
            <X aria-hidden size={20} />
          </IconButton>
        </div>
        <div className="stats">
          <LengthCard
            colour="yellow"
            label="Width"
            metres={width}
            onChange={(value) => resize([value, height, depth])}
            unit={unit}
          />
          {!rug && (
            <LengthCard
              colour="orange"
              label="Height"
              max={room.height}
              metres={height}
              onChange={(value) => resize([width, value, depth])}
              unit={unit}
            />
          )}
          {isItem && !flat && (
            <LengthCard
              colour="purple"
              label={rug ? 'Length' : 'Depth'}
              metres={depth}
              onChange={(value) => resize([width, height, value])}
              unit={unit}
            />
          )}
        </div>
      </section>
    </div>
  )
}
