// Writes public/THIRD_PARTY_NOTICES.txt: the libraries bundled into the extension, with the license they come under. Run with
// npm run notices after a dependency changes.
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const packageOf = (name: string) => JSON.parse(readFileSync(resolve(root, 'node_modules', name, 'package.json'), 'utf8'))

const BUNDLED = [
  { name: 'pdfjs-dist', title: 'PDF.js', copyright: 'Copyright Mozilla Foundation', home: 'https://github.com/mozilla/pdf.js' },
  { name: 'stickyflow', title: 'stickyflow.js', copyright: 'Copyright Stickyflow', home: 'https://github.com/Stickyflow/stickyflow.js' },
]

const parts = BUNDLED.map(({ name, title, copyright, home }) => {
  const { version, license } = packageOf(name)
  if (license !== 'Apache-2.0') throw new Error(`${name} is licensed under ${license}; its notice needs its own text`)
  return `${title} ${version}\n${copyright}\nLicensed under the Apache License, Version 2.0.\n${home}`
})

const apache = readFileSync(resolve(root, 'node_modules/pdfjs-dist/LICENSE'), 'utf8').trim()
const text = `Stickyflow for PDF includes the following libraries.\n\n${parts.join('\n\n')}\n\n${'-'.repeat(72)}\n\n${apache}\n`
writeFileSync(resolve(root, 'public/THIRD_PARTY_NOTICES.txt'), text)
console.log('public/THIRD_PARTY_NOTICES.txt')
