import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const manifest = resolve(root, 'rust-ui', 'Cargo.toml')
const args = ['build', '--locked', '--release', '--manifest-path', manifest]

// The GNU toolchain's linker misreads rustc's paths when the repository lives
// under a directory with a space (for example "Seth Miller"), so prefer the
// MSVC toolchain on Windows when it is installed.
if (process.platform === 'win32') {
  const msvc = spawnSync('cargo', ['+stable-x86_64-pc-windows-msvc', '--version'], {
    stdio: 'ignore'
  })
  if (msvc.status === 0) args.unshift('+stable-x86_64-pc-windows-msvc')
}

const result = spawnSync('cargo', args, { cwd: root, stdio: 'inherit' })
if (result.error) throw result.error
process.exit(result.status ?? 1)
