// The drawing as it is printed: without its controls, such as sliders, which only the live figure in the viewer needs.
export function withoutControls(svg: string): string {
  return svg
    .replace(/<(\w+)\b[^>]*data-sf-role="widget"[^>]*\/>/g, '')
    .replace(/<(\w+)\b[^>]*data-sf-role="widget"[^>]*>[\s\S]*?<\/\1>/g, '')
}
