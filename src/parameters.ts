export interface ParameterControl {
  key: string
  label: string
  value: number
  min: number
  max: number
  step: number
}

// A parameter with a range gets a control. The range is a note in the file itself, as `floors: 6 // 2..9 step 1, Floors`.
const LINE = /^(\s*)(\w+):\s*(-?[\d.]+)\s*\/\/\s*(-?[\d.]+)\.\.(-?[\d.]+)\s+step\s+([\d.]+)(?:,\s*(.+?))?\s*$/

function blockLines(source: string): { lines: string[]; start: number; end: number } | null {
  const lines = source.split('\n')
  const start = lines.findIndex((line) => /^\s*Parameters\s+\w+\s*\{/.test(line))
  if (start < 0) return null
  const end = lines.findIndex((line, index) => index > start && /^\s*\}\s*$/.test(line))
  return end < 0 ? null : { lines, start, end }
}

export function readParameterControls(source: string): ParameterControl[] {
  const block = blockLines(source)
  if (!block) return []
  return block.lines.slice(block.start + 1, block.end).flatMap((line) => {
    const match = LINE.exec(line)
    return match ? [{ key: match[2], value: Number(match[3]), min: Number(match[4]), max: Number(match[5]), step: Number(match[6]), label: match[7] ?? match[2] }] : []
  })
}

export function writeParameter(source: string, key: string, value: number): string {
  const block = blockLines(source)
  if (!block) return source
  const lines = [...block.lines]
  for (let index = block.start + 1; index < block.end; index++) {
    lines[index] = lines[index].replace(new RegExp(String.raw`^(\s*${key}:\s*)-?[\d.]+`), `$1${value}`)
  }
  return lines.join('\n')
}
