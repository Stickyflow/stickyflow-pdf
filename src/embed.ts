// What a PDF carries for the extension, as an attachment named stickyflow.json.
export const EMBED_NAME = 'stickyflow.json'

// The optional content group that holds the note to install the extension, hidden by the viewer of the extension.
export const HINT_LAYER = 'stickyflow-hint'

export interface EmbeddedFigure {
  // The page, counted from 0.
  page: number
  // Where the figure lies on the page, in PDF points from the lower left: x, y, width, height.
  rect: [number, number, number, number]
  sfl: string
  // For a 3D scene: its controls as a drawing of their own, shown still below the scene and writing the same Parameters.
  controls?: string
  // Rows for the data sources of the SFL, by name.
  data?: Record<string, unknown>
  // Files the SFL names, such as 3D models, each carried as an attachment of this name.
  assets?: Record<string, string>
}

export interface StickyflowEmbed {
  version: 1
  figures: EmbeddedFigure[]
}
