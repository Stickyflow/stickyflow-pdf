import { createBindingRuntime, createDataSource, type DataSource } from 'stickyflow/binding'
import { connectInteraction, createViewer } from 'stickyflow/viewer'
import type { EmbeddedFigure } from './embed'
import { readParameterControls } from './parameters'

// The figure lives in the place of its picture: drawn by stickyflow, with its data sources and, for a drawing with parameters, a control
// for each of them.
// Each figure on the page gets ids of its own, or a url(#id) in one drawing would find the clip or gradient of another.
let figureCount = 0

export function mountFigure(host: HTMLElement, figure: EmbeddedFigure, files: Map<string, string>): void {
  const stage = document.createElement('div')
  stage.className = 'figure-stage'
  host.append(stage)
  const source = figure.sfl
  const renderOptions = { padding: 0, idPrefix: `figure-${++figureCount}` }
  const resolveAsset = (asset: string) => files.get(figure.assets?.[asset] ?? '') ?? null
  // A 3D scene can be turned, zoomed and its objects moved, as in the Playground. A flat drawing stays where it is, so the page scrolls over it.
  const scene = /^\s*Scene\s+\w+\s*\{/m.test(source)
  const viewer = createViewer({ container: stage, source, interactive: scene, selectable: false, renderOptions, resolveAsset })
  if (scene) viewer.setMeshEditing(true)
  host.classList.toggle('is-scene', scene)

  const runtime = createBindingRuntime(source, { renderOptions })
  const sources: Record<string, DataSource> = {}
  for (const [name, rows] of Object.entries(figure.data ?? {})) {
    if (runtime.graph.contracts.has(name)) {
      sources[name] = createDataSource(rows as never)
      runtime.registerSource(name, sources[name])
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
