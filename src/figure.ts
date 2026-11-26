import { createBindingRuntime, createDataSource, type MutableDataSource } from 'stickyflow/binding'
import { connectInteraction, createViewer } from 'stickyflow/viewer'
import type { EmbeddedFigure } from './embed'
import { readParameterControls } from './parameters'

// The figure lives in the place of its picture: drawn by stickyflow, with its data sources and, for a drawing with parameters, a control
// for each of them.
// Each figure on the page gets ids of its own, or a url(#id) in one drawing would find the clip or gradient of another.
let figureCount = 0

// The sources that run on their own, as in the playground: "clock" shows the real time, "countdown" counts 10 to 0 and starts over.
const WEEKDAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
const LIVE: Record<string, () => Record<string, number | string>> = {
  clock: () => {
    const now = new Date()
    return { hour: now.getHours(), minute: now.getMinutes(), second: now.getSeconds(), day: now.getDate(), weekday: WEEKDAYS[now.getDay()] }
  },
  countdown: (() => {
    let seconds = 11
    return () => ({ seconds: (seconds = seconds <= 0 ? 10 : seconds - 1) })
  })(),
}

// A record with a plain value for every field: no text, zero, off.
function plainRow(fields: Record<string, string>): Record<string, number | string | boolean> {
  return Object.fromEntries(Object.entries(fields).map(([field, type]) => [field, type === 'string' ? '' : type === 'boolean' ? false : 0]))
}

export function mountFigure(host: HTMLElement, figure: EmbeddedFigure, files: Map<string, string>): void {
  const stage = document.createElement('div')
  stage.className = 'figure-stage'
  host.append(stage)
  const source = figure.sfl
  const renderOptions = { padding: 0, idPrefix: `figure-${++figureCount}` }
  const resolveAsset = (asset: string) => files.get(figure.assets?.[asset] ?? '') ?? null
  // A 3D scene can be turned, zoomed and its objects moved, as in the Playground. A flat drawing stays where it is, so the page scrolls over it.
  // The ground of the figure is the fill of its canvas, as in the playground; white without one.
  const canvasFill = /Style\s+tpl_canvas\s*\{[^}]*?\bfill:\s*"(#[0-9a-fA-F]{3,8})"/.exec(source)?.[1]
  if (canvasFill) host.style.background = canvasFill
  const scene = /^\s*Scene\s+\w+\s*\{/m.test(source)
  const viewer = createViewer({ container: stage, source, interactive: scene, selectable: false, renderOptions, resolveAsset })
  if (scene) viewer.setMeshEditing(true)
  host.classList.toggle('is-scene', scene)

  const runtime = createBindingRuntime(source, { renderOptions })
  const sources: Record<string, MutableDataSource> = {}
  for (const [name, rows] of Object.entries(figure.data ?? {})) {
    if (runtime.graph.contracts.has(name)) {
      sources[name] = createDataSource(rows as never)
      runtime.registerSource(name, sources[name])
    }
  }
  // Every other data source starts with plain values, so that its handlers, such as onTick, have a record to change, and a clock or a
  // countdown runs on its own, as in the playground.
  for (const contract of runtime.graph.contracts.values()) {
    if (contract.parameters || sources[contract.name]) continue
    const live = LIVE[contract.name]
    const own = (row: Record<string, number | string>) => Object.fromEntries(Object.entries(row).filter(([field]) => field in contract.fields))
    const start = contract.mode === 'record' ? { ...plainRow(contract.fields), ...(live ? own(live()) : {}) } : []
    sources[contract.name] = createDataSource(start as never)
    runtime.registerSource(contract.name, sources[contract.name])
    if (live && contract.mode === 'record') {
      const timer = window.setInterval(() => {
        if (!host.isConnected) window.clearInterval(timer)
        else sources[contract.name].set({ ...(sources[contract.name].get() as object), ...own(live()) } as never)
      }, 1000)
    }
  }
  if (runtime.graph.contracts.size > 0) {
    runtime.attach(viewer)
    connectInteraction(viewer, runtime)
  }

  const block = /^\s*Parameters\s+(\w+)\s*\{/m.exec(source)?.[1]

  // A scene that is turned and zoomed brings its controls as a drawing of their own, which stays still below it. Both share the record of
  // the Parameters, so a slider below changes the scene above.
  if (figure.controls && block) {
    const controlsStage = document.createElement('div')
    controlsStage.className = 'figure-stage figure-stage-controls'
    host.append(controlsStage)
    const controlsOptions = { padding: 0, idPrefix: `figure-${figureCount}-controls` }
    const controlsViewer = createViewer({ container: controlsStage, source: figure.controls, selectable: false, renderOptions: controlsOptions })
    const controlsRuntime = createBindingRuntime(figure.controls, { renderOptions: controlsOptions })
    const defaults = runtime.graph.contracts.get(block)?.parameters ?? {}
    const values = createDataSource({ ...defaults })
    runtime.registerSource(block, values)
    controlsRuntime.registerSource(block, values)
    controlsRuntime.attach(controlsViewer)
    connectInteraction(controlsViewer, controlsRuntime)
    // Each drawing takes the share of the height that its own shape asks for.
    const height = (svg: SVGSVGElement) => svg.viewBox.baseVal.height / Math.max(svg.viewBox.baseVal.width, 1)
    const share = height(controlsViewer.svg) / (height(viewer.svg) + height(controlsViewer.svg))
    stage.style.bottom = `${share * 100}%`
    controlsStage.style.top = `${(1 - share) * 100}%`
  }

  // Controls of its own for the parameters, unless the drawing has them in it already. They write the values to the record of the
  // Parameters block, so the runtime makes the drawing again, at most once a frame.
  const inDrawing = !!figure.controls || (block ? new RegExp(String.raw`<->\s*${block}\.`).test(source) : false)
  const controls = block && !inDrawing ? readParameterControls(source) : []
  if (block && controls.length > 0) {
    // The record holds every number of the block, not only those with a control, or the runtime would not take it.
    const defaults = runtime.graph.contracts.get(block)?.parameters ?? {}
    const values = createDataSource({ ...defaults, ...Object.fromEntries(controls.map((control) => [control.key, control.value])) })
    runtime.registerSource(block, values)
    const panel = document.createElement('div')
    panel.className = 'figure-controls'
    for (const control of controls) {
      const row = document.createElement('label')
      row.className = 'figure-control'
      const name = document.createElement('span')
      name.textContent = control.label
      const value = document.createElement('output')
      value.textContent = String(control.value)
      const input = document.createElement('input')
      input.type = 'range'
      input.min = String(control.min)
      input.max = String(control.max)
      input.step = String(control.step)
      input.value = String(control.value)
      input.addEventListener('input', () => {
        value.textContent = input.value
        values.set({ ...(values.get() as Record<string, number>), [control.key]: Number(input.value) })
      })
      row.append(name, value, input)
      panel.append(row)
    }
    host.append(panel)
  }
  const badge = document.createElement('span')
  badge.className = 'figure-badge'
  badge.textContent = 'Interactive'
  host.append(badge)
}
