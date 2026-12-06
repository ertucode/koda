// Builds the macOS directory-listing addon and copies it into dist-electron so
// electron-builder packages it with the app.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const addonDir = path.join(root, 'native', 'listdir')
const builtPath = path.join(addonDir, 'build', 'Release', 'listdir.node')

if (process.platform !== 'darwin') {
  console.log('Skipping native listdir addon: macOS only.')
  process.exit(0)
}

function buildWithNodeGyp() {
  const nodeGyp = path.join(root, 'node_modules', '.bin', 'node-gyp')
  if (!fs.existsSync(nodeGyp)) throw new Error('node-gyp not found')
  execFileSync(nodeGyp, ['rebuild', '--directory', addonDir], { stdio: 'inherit' })
}

function buildWithClang() {
  const includeCandidates = [
    path.resolve(path.dirname(process.execPath), '..', 'include', 'node'),
    '/opt/homebrew/include/node',
    '/usr/local/include/node',
    path.resolve(root, 'node_modules', 'node-gyp', '..', '..', 'include', 'node'),
  ]
  const include = includeCandidates.find(candidate => fs.existsSync(path.join(candidate, 'node_api.h')))
  if (!include) throw new Error('Could not find node_api.h')
  fs.mkdirSync(path.dirname(builtPath), { recursive: true })
  execFileSync(
    'xcrun',
    [
      'clang',
      '-O2',
      '-dynamiclib',
      '-undefined',
      'dynamic_lookup',
      '-I',
      include,
      '-o',
      builtPath,
      path.join(addonDir, 'listdir.c'),
    ],
    { stdio: 'inherit' }
  )
}

try {
  buildWithNodeGyp()
} catch (error) {
  console.warn('node-gyp build failed, falling back to clang:', error instanceof Error ? error.message : error)
  buildWithClang()
}

const outputDir = path.join(root, 'dist-electron', 'native')
fs.mkdirSync(outputDir, { recursive: true })
fs.copyFileSync(builtPath, path.join(outputDir, 'listdir.node'))
console.log('Built native addon:', path.join(outputDir, 'listdir.node'))
