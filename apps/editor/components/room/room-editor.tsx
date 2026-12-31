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
  Check,
  Copy,
  ImagePlus,
  Lightbulb,
  LightbulbOff,
  List,
  Maximize,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import Link from 'next/link'
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import type { SceneMeta } from '@/components/scene-loader'
import { useLocalArtifactStore } from '@/lib/local-artifact-store'
import {
  isPlaced,
  type Placed,
  placedThings,
  type Room,
  type RoomSize,
  readRoom,
  type SceneNodes,
  sizeOf,
} from '@/lib/room/geometry'
import { isDark, isLampAsset, moodPage, readLamp, readLighting } from '@/lib/room/lighting'
import {
  buildStarterRoom,
  duplicateItem,
  removePlaced,
  renamePlaced,
  resizePlaced,
  setLamp,
  turnItem,
} from '@/lib/room/room-edits'
import { formatSize, type LengthUnit } from '@/lib/room/units'
import { useRoomSave } from '@/lib/room/use-room-save'
import { IconButton, LengthCard, Segments } from './controls'
import { UNIT_KEY } from './new-room'
import { AddPanel, type AddTab, LampSettings, RoomPanel } from './panels'
import { type Clear, RoomStage, type StageHandle } from './stage'
import { type Layout, useLayout } from './use-layout'
import './room.css'

const SAVE_TEXT: Record<SaveStatus, string> = {
  idle: 'Saved',
  saved: 'Saved',
  pending: 'Saving…',
  saving: 'Saving…',
  paused: 'Saving…',
  error: 'Not saved. Trying again…',
}

const MODES = [
  { value: 'edit', label: 'Edit' },
  { value: 'view', label: 'View' },
] as const
type Mode = (typeof MODES)[number]['value']

/** What the bars and open panels cover, so the room is shown in what is left. As in room.css. */
function clearFor(layout: Layout, mode: Mode, adding: boolean, side: boolean): Clear {
  const clear: Clear = { top: 88, right: 20, bottom: 20, left: 20 }
  if (mode === 'view') return clear
  if (layout === 'wide')
    return adding ? { ...clear, left: 384 } : { ...clear, left: 232, right: side ? 340 : 20 }
  const { innerHeight } = window
  if (adding) return { ...clear, bottom: Math.min(innerHeight * 0.52, 560) + 14 }
  if (layout === 'phone') return { ...clear, bottom: side ? innerHeight * 0.46 + 84 : 90 }
  return { ...clear, top: 88 + (side ? Math.min(innerHeight * 0.38, 460) : 0), bottom: 90 }
}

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
  const layout = useLayout()
  const [mode, setMode] = useState<Mode>('edit')
  const [adding, setAdding] = useState<AddTab | null>(null)
  // Beside the room there is space for both; on a phone, only for one at a time.
  const [listChoice, setShowList] = useState<boolean | null>(null)
  const showList = listChoice ?? layout !== 'phone'
  const [settingsChoice, setShowSettings] = useState<boolean | null>(null)
  const showSettings = settingsChoice ?? layout !== 'phone'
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

  const lighting = useMemo(
    () => readLighting(room?.siteId ? nodes[room.siteId] : undefined),
    [nodes, room?.siteId],
  )
  const steadyLighting = useSteady(lighting)

  const select = useCallback(
    (id: string | null) => {
      setSelected(id)
      if (!id) return
      setAdding(null)
      setShowSettings(true)
      if (layout === 'phone') setShowList(false)
    },
    [layout],
  )
  const toggleAdding = (tab: AddTab) => setAdding((now) => (now ? null : tab))
  const toggleList = () => {
    setShowList(!showList)
    if (layout === 'phone') setShowSettings(false)
  }
  const toggleSettings = () => {
    setShowSettings(!showSettings)
    if (layout === 'phone') setShowList(false)
  }
  const editing = mode === 'edit'
  const listOpen = editing && showList && !adding
  const settingsOpen = editing && showSettings && !adding
  const sideOpen = layout === 'phone' ? settingsOpen : listOpen || settingsOpen
  const clear = useMemo(
    () => clearFor(layout, mode, adding !== null, sideOpen),
    [layout, mode, adding, sideOpen],
  )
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

  const picked = room && selected ? nodes[selected as never] : undefined
  const thing = room && isPlaced(picked, room) ? picked : null
  useEffect(() => {
    if (selected && !thing) setSelected(null)
  }, [selected, thing])

  return (
    <div
      className="room-ui room-editor"
      data-dark={isDark(lighting.mood) || undefined}
      style={{ '--mood': moodPage(lighting.mood) } as CSSProperties}
    >
      <main aria-label="Room" className="room-stage">
        {room && (
          <RoomStage
            clear={clear}
            handle={stage}
            lighting={steadyLighting}
            onSelect={editing ? select : ignore}
            onThumbnail={saveThumbnail}
            room={room}
            sceneId={meta.id}
            selectedId={editing ? selected : null}
          />
        )}
      </main>

      <header className="room-top">
        <div className="glass room-title">
          <Link aria-label="Close" className="icon-button" href="/">
            <X aria-hidden size={22} />
          </Link>
          <div>
            <NameField label="Room name" name={name} onRename={rename} />
            <p>{room && formatSize([room.width, room.length], unit)}</p>
          </div>
        </div>
        <div className="glass room-mode">
          <Segments label="Mode" onChange={setMode} options={MODES} value={mode} />
        </div>
        <div className="glass room-pill">
          {editing && <History />}
          <IconButton label="Show the whole room" onClick={() => stage.current?.look('corner')}>
            <Maximize aria-hidden size={20} />
          </IconButton>
          <p aria-live="polite" className="saved" data-status={status}>
            {SAVE_TEXT[status] === 'Saved' && <Check aria-hidden size={16} strokeWidth={3} />}
            <span>{SAVE_TEXT[status]}</span>
          </p>
        </div>
      </header>

      {room && listOpen && (
        <nav aria-label="Things in the room" className="glass room-things">
          <ThingList onSelect={select} selectedId={selected} things={placedThings(nodes, room)} />
        </nav>
      )}

      {editing && (
        <div className="glass room-actions">
          <IconButton
            aria-expanded={adding !== null}
            className="add"
            label="Add something"
            onClick={() => toggleAdding('furniture')}
          >
            <Plus aria-hidden size={26} strokeWidth={2.4} />
          </IconButton>
          <IconButton label="Add from a photo" onClick={() => setAdding('photo')}>
            <ImagePlus aria-hidden size={22} />
          </IconButton>
          <IconButton aria-pressed={listOpen} label="List of things" onClick={toggleList}>
            <List aria-hidden size={22} />
          </IconButton>
          <IconButton aria-pressed={settingsOpen} label="Settings" onClick={toggleSettings}>
            <SlidersHorizontal aria-hidden size={21} />
          </IconButton>
        </div>
      )}

      {room && settingsOpen && (
        <section
          aria-label={thing ? 'Selected thing' : 'Room settings'}
          className="glass room-settings"
          key={thing?.id ?? 'room'}
        >
          {thing ? (
            <ThingPanel
              node={thing}
              onMessage={setMessage}
              onSelect={select}
              room={room}
              unit={unit}
            />
          ) : (
            <>
              <div className="room-panel-head">
                <h2>{name}</h2>
              </div>
              <div className="room-panel-body rows">
                <RoomPanel
                  fullEditor={`/project/${meta.id}/advanced`}
                  onLook={(from) => stage.current?.look(from)}
                  onUnitChange={changeUnit}
                  room={room}
                  unit={unit}
                />
              </div>
            </>
          )}
        </section>
      )}

      {room && editing && adding && (
        <section aria-label="Add something" className="glass room-add">
          <div className="room-panel-head">
            <h2>Add</h2>
            <IconButton className="filled" label="Close" onClick={() => setAdding(null)}>
              <X aria-hidden size={20} />
            </IconButton>
          </div>
          <div className="room-panel-body">
            <AddPanel
              facingWall={() => stage.current?.facingWall()}
              onAdded={select}
              onMessage={setMessage}
              onTab={setAdding}
              room={room}
              tab={adding}
              unit={unit}
            />
          </div>
        </section>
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

const ignore = () => {}

/** The same object for as long as it says the same, so an edit elsewhere does not relight the room. */
function useSteady<T>(value: T): T {
  const steady = useRef(value)
  if (JSON.stringify(steady.current) !== JSON.stringify(value)) steady.current = value
  return steady.current
}

function NameField({
  label,
  name,
  onRename,
}: {
  label: string
  name: string
  onRename: (name: string) => void
}) {
  const [text, setText] = useState(name)
  useEffect(() => setText(name), [name])
  return (
    <input
      aria-label={label}
      className="name-field"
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

function History() {
  const canUndo = useStore(useScene.temporal, (state) => state.pastStates.length > 0)
  const canRedo = useStore(useScene.temporal, (state) => state.futureStates.length > 0)
  return (
    <>
      <IconButton disabled={!canUndo} label="Undo" onClick={() => runUndo()}>
        <Undo2 aria-hidden size={21} />
      </IconButton>
      <IconButton disabled={!canRedo} label="Redo" onClick={() => runRedo()}>
        <Redo2 aria-hidden size={21} />
      </IconButton>
    </>
  )
}

const nameOf = (node: Placed) =>
  node.name || (node.type === 'item' ? node.asset.name : node.type === 'door' ? 'Door' : 'Window')

function ThingList({
  things,
  selectedId,
  onSelect,
}: {
  things: Placed[]
  selectedId: string | null
  onSelect: (id: string | null) => void
}) {
  const sorted = things
    .map((node) => ({ node, name: nameOf(node) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return (
    <ul>
      {sorted.map(({ node, name }) => {
        const lamp = node.type === 'item' ? readLamp(node) : null
        return (
          <li key={node.id}>
            <button
              aria-pressed={node.id === selectedId}
              onClick={() => onSelect(node.id === selectedId ? null : node.id)}
              type="button"
            >
              {name}
            </button>
            {node.type === 'item' && lamp && (
              <IconButton
                aria-pressed={lamp.on}
                label={`${name}: light`}
                onClick={() => setLamp(node, { ...lamp, on: !lamp.on })}
              >
                {lamp.on ? (
                  <Lightbulb aria-hidden fill="#ffdb57" size={18} />
                ) : (
                  <LightbulbOff aria-hidden size={18} />
                )}
              </IconButton>
            )}
          </li>
        )
      })}
    </ul>
  )
}

const TURN = Math.PI / 4

function ThingPanel({
  node,
  room,
  unit,
  onSelect,
  onMessage,
}: {
  node: Placed
  room: Room
  unit: LengthUnit
  onSelect: (id: string | null) => void
  onMessage: (message: string) => void
}) {
  const [width, height, depth] = sizeOf(node)
  const isItem = node.type === 'item'
  const flat = isItem && node.asset.tags?.some((tag) => tag === 'poster' || tag === 'curtain')
  const rug = isItem && node.asset.tags?.includes('rug')
  // What an item with moving parts does is its own light and motion.
  const canGlow =
    isItem && !node.asset.interactive?.effects.some((effect) => effect.kind === 'animation')
  const resize = (size: [number, number, number]) => {
    if (resizePlaced(room, node, size)) return true
    onMessage('That does not fit on this wall next to what is already there.')
    return false
  }
  const lampFirst = isItem && isLampAsset(node.asset)
  const sizes = (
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
  )
  return (
    <>
      <div className="room-panel-head">
        <NameField
          label="Name"
          name={nameOf(node)}
          onRename={(next) => renamePlaced(node.id, next)}
        />
        <IconButton className="filled" label="Done" onClick={() => onSelect(null)}>
          <X aria-hidden size={20} />
        </IconButton>
      </div>
      <div className="room-panel-body">
        <div className="tools">
          {isItem && (!node.asset.attachTo || node.asset.attachTo === 'ceiling') && (
            <>
              <IconButton
                className="filled"
                label="Turn left"
                onClick={() => turnItem(room, node, node.rotation[1] + TURN)}
              >
                <RotateCcw aria-hidden size={20} />
              </IconButton>
              <IconButton
                className="filled"
                label="Turn right"
                onClick={() => turnItem(room, node, node.rotation[1] - TURN)}
              >
                <RotateCw aria-hidden size={20} />
              </IconButton>
            </>
          )}
          {isItem && (
            <IconButton
              className="filled"
              label="Duplicate"
              onClick={() => onSelect(duplicateItem(room, node))}
            >
              <Copy aria-hidden size={20} />
            </IconButton>
          )}
          <IconButton
            className="filled danger"
            label="Remove"
            onClick={() => removePlaced(node.id)}
          >
            <Trash2 aria-hidden size={20} />
          </IconButton>
        </div>
        {!lampFirst && sizes}
        {canGlow && <LampSettings item={node} />}
        {lampFirst && sizes}
      </div>
    </>
  )
}
