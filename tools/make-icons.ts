// Makes the icons of the extension from the logo, square and with a little room around it.
import { readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

const logo = readFileSync('public/icons/icon.svg', 'utf8')
const inner = logo.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')
const viewBox = /viewBox="([^"]+)"/.exec(logo)?.[1].split(/\s+/).map(Number) ?? [0, 0, 371, 384]
const side = Math.max(viewBox[2], viewBox[3]) * 1.12
const square = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox[0] - (side - viewBox[2]) / 2} ${viewBox[1] - (side - viewBox[3]) / 2} ${side} ${side}">${inner}</svg>`
for (const size of [16, 32, 48, 128]) {
  writeFileSync(`public/icons/icon-${size}.png`, new Resvg(square, { fitTo: { mode: 'width', value: size } }).render().asPng())
}
console.log('icons made')
