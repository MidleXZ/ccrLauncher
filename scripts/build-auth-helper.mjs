import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const helper = resolve(root, 'auth-helper')
const wrapper = process.platform === 'win32' ? 'gradlew.bat' : './gradlew'
const result = spawnSync(wrapper, ['stageRuntime'], {
  cwd: helper,
  stdio: 'inherit',
  shell: process.platform === 'win32'
})

if (result.error) throw result.error
process.exit(result.status ?? 1)
