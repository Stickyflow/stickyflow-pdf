// Packs dist/ into release/stickyflow-pdf-<version>.zip for the Chrome Web Store, after npm run build. The version is the one of the
// manifest, which has to be the one of package.json.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const dist = resolve(root, 'dist')
const manifest = JSON.parse(readFileSync(resolve(dist, 'manifest.json'), 'utf8'))
const { version } = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
if (manifest.version !== version) throw new Error(`manifest.json says ${manifest.version}, package.json ${version}`)
if (!existsSync(resolve(dist, 'THIRD_PARTY_NOTICES.txt'))) throw new Error('THIRD_PARTY_NOTICES.txt is missing, run npm run notices')

const release = resolve(root, 'release')
const zip = resolve(release, `stickyflow-pdf-${version}.zip`)
mkdirSync(release, { recursive: true })
rmSync(zip, { force: true })
// The files lie at the root of the zip, as the store wants them.
execFileSync('tar', ['-a', '-c', '-f', zip, '-C', dist, ...readdirSync(dist)], { stdio: 'inherit' })
console.log(zip)
