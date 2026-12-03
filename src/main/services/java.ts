import { execFile } from 'child_process'
import { existsSync, readdirSync } from 'fs'
import { join } from 'path'
import type { JavaInfo } from '../../shared/types'

const JAVA_PATTERNS = [
  '/usr/lib/jvm/*/bin/java',
  '/usr/java/*/bin/java',
  '/opt/java/*/bin/java',
  '/opt/jdk*/bin/java',
  '/Library/Java/JavaVirtualMachines/*/Contents/Home/bin/java'
]

function expandCandidate(pattern: string): string[] {
  if (!pattern.includes('*')) return [pattern]
  const parts = pattern.split('/')
  let paths = ['/']
  for (const part of parts) {
    if (!part) continue
    if (!part.includes('*')) {
      paths = paths.map((p) => join(p, part))
      continue
    }
    const regex = new RegExp(`^${part.replace(/\./g, '\\.').replace(/\*/g, '.*')}$`, 'i')
    const next: string[] = []
    for (const base of paths) {
      try {
        for (const entry of readdirSync(base)) {
          if (regex.test(entry)) next.push(join(base, entry))
        }
      } catch {
        /* ignore */
      }
    }
    paths = next
  }
  return paths.filter((p) => existsSync(p))
}

export function javaCandidates(explicit?: string): string[] {
  const candidates: string[] = []
  if (explicit) candidates.push(explicit)
  if (process.env.JAVA_HOME) candidates.push(join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'java.exe' : 'java'))
  if (process.platform === 'win32') {
    const roots = [
      process.env['ProgramFiles'] ?? 'C:\\Program Files',
      process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
      process.env.LOCALAPPDATA ?? ''
    ]
    const vendors = ['Java', 'Eclipse Adoptium', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto']
    for (const root of roots) {
      if (!root) continue
      for (const vendor of vendors) {
        const base = join(root, vendor)
        try {
          for (const dir of readdirSync(base)) {
            candidates.push(join(base, dir, 'bin', 'java.exe'))
          }
        } catch {
          /* ignore */
        }
      }
    }
  } else {
    for (const pattern of JAVA_PATTERNS) candidates.push(...expandCandidate(pattern))
  }
  candidates.push('java')
  return [...new Set(candidates)]
}

function parseVersion(output: string): { version?: string; vendor?: string; major?: number } {
  const match = output.match(/version "([^"]+)"/) ?? output.match(/openjdk version "([^"]+)"/)
  const version = match?.[1]
  let major: number | undefined
  if (version) {
    major = version.startsWith('1.') ? parseInt(version.split('.')[1], 10) : parseInt(version.split('.')[0], 10)
  }
  let vendor: string | undefined
  const lower = output.toLowerCase()
  if (lower.includes('temurin') || lower.includes('adoptium')) vendor = 'Eclipse Temurin'
  else if (lower.includes('microsoft')) vendor = 'Microsoft'
  else if (lower.includes('graal')) vendor = 'GraalVM'
  else if (lower.includes('zulu')) vendor = 'Azul Zulu'
  else if (lower.includes('corretto')) vendor = 'Amazon Corretto'
  else if (lower.includes('openjdk')) vendor = 'OpenJDK'
  else if (lower.includes('java(tm)')) vendor = 'Oracle Java'
  return { version, vendor, major }
}

function probe(path: string, timeout = 6000): Promise<JavaInfo> {
  return new Promise((resolve) => {
    execFile(path, ['-version'], { timeout }, (error, _stdout, stderr) => {
      if (error && !stderr) {
        resolve({ path, found: false })
        return
      }
      const parsed = parseVersion(stderr || _stdout || '')
      resolve({ path, found: true, ...parsed })
    })
  })
}

export async function detectJava(explicit?: string, minMajor?: number): Promise<JavaInfo> {
  // An explicitly selected runtime is always respected, even if it turns out
  // to be too old. The launcher can then report exactly which Java was used.
  if (explicit) {
    const info = await probe(explicit)
    if (info.found) return info
  }

  const candidates = javaCandidates().filter((candidate) => candidate !== explicit)
  const found: JavaInfo[] = []
  for (const candidate of candidates) {
    if (candidate !== 'java' && !existsSync(candidate)) continue
    const info = await probe(candidate)
    if (info.found) found.push(info)
  }
  if (!found.length) return { path: explicit || 'java', found: false }

  if (!minMajor) {
    // No requirement: newest runtime is the safest default.
    return found.reduce((best, info) => ((info.major ?? 0) > (best.major ?? 0) ? info : best))
  }

  // Prefer the oldest runtime that satisfies the game. Running old Minecraft
  // on a much newer Java can break in subtle ways.
  const satisfying = found
    .filter((info) => (info.major ?? 0) >= minMajor)
    .sort((a, b) => (a.major ?? 0) - (b.major ?? 0))
  if (satisfying.length) return satisfying[0]

  // Nothing satisfies the requirement. Return the newest runtime so the error
  // message can show the user what was actually available.
  return found.reduce((best, info) => ((info.major ?? 0) > (best.major ?? 0) ? info : best))
}

export function requiredJavaMajor(gameVersion: string): number {
  const [major, minor = 0, patch = 0] = gameVersion.split('.').map((n) => parseInt(n, 10) || 0)
  // Minecraft switched to year-based versions (26.x) built with Java 25.
  if (major >= 26) return 25
  if (major > 1 || minor >= 21) return 21
  if (minor === 20 && patch >= 5) return 21
  if (minor >= 18) return 17
  if (minor >= 17) return 16
  return 8
}
