import type {
  ContentType,
  LoaderKind,
  ModFile,
  ModProject,
  ModResult,
  ModSearchQuery
} from '../../shared/types'
import { fetchJson } from './http'

const API = 'https://api.curseforge.com/v1'
const MINECRAFT_GAME_ID = 432

const CLASS_IDS: Record<ContentType, number> = {
  mod: 6,
  resourcepack: 12,
  shader: 6552,
  datapack: 6945
}

const URL_SLUGS: Record<ContentType, string> = {
  mod: 'mc-mods',
  resourcepack: 'texture-packs',
  shader: 'shaders',
  datapack: 'data-packs'
}

const LOADER_IDS: Record<LoaderKind, number> = {
  vanilla: 0,
  forge: 1,
  fabric: 4,
  quilt: 5,
  neoforge: 6
}

interface CfMod {
  id: number
  gameId: number
  name: string
  slug: string
  links: { websiteUrl?: string; sourceUrl?: string; issuesUrl?: string }
  summary: string
  status: number
  downloadCount: number
  isFeatured: boolean
  primaryCategoryId: number
  categories: { id: number; name: string; slug: string; classId: number }[]
  classId: number
  authors: { id: number; name: string; url: string }[]
  logo: { id: number; url: string; thumbnailUrl: string; title: string } | null
  screenshots: { id: number; url: string; thumbnailUrl: string; title: string }[]
  latestFiles: CfFile[]
  latestFilesIndexes: {
    gameVersion: string
    fileId: number
    filename: string
    releaseType: number
    gameVersionTypeId?: number
    modLoader?: number
  }[]
  dateCreated: string
  dateModified: string
  dateReleased: string
  allowModDistribution: boolean | null
}

interface CfFile {
  id: number
  gameId: number
  modId: number
  isAvailable: boolean
  displayName: string
  fileName: string
  releaseType: number
  fileStatus: number
  hashes: { value: string; algo: number }[]
  fileDate: string
  fileLength: number
  downloadCount: number
  downloadUrl: string | null
  gameVersions: string[]
  sortableGameVersions: { gameVersionName: string; gameVersionPadded: string; gameVersion: string; gameVersionReleaseDate: string; gameVersionTypeId: number }[]
  dependencies: { modId: number; relationType: number }[]
  isServerPack: boolean
  fileFingerprint: number
  modules: unknown[]
}

interface CfSearchResponse {
  data: CfMod[]
  pagination: { index: number; pageSize: number; resultCount: number; totalCount: number }
}

function stripHtml(html: string): string {
  if (!html) return ''
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<li[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export class CurseforgeService {
  constructor(private getKey: () => string) {}

  private headers(): Record<string, string> {
    const key = this.getKey().trim()
    if (!key) {
      throw new Error(
        'A CurseForge API key is required. Add one in Settings → Integrations to browse CurseForge.'
      )
    }
    return { 'x-api-key': key }
  }

  async testKey(key: string): Promise<{ ok: boolean; message: string }> {
    if (!key.trim()) return { ok: false, message: 'Enter an API key first.' }
    try {
      await fetchJson(`${API}/games/${MINECRAFT_GAME_ID}`, {
        headers: { 'x-api-key': key.trim() }
      })
      return { ok: true, message: 'Connected to CurseForge.' }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      if (message.includes('403')) {
        return { ok: false, message: 'CurseForge rejected this key (403). Check it and try again.' }
      }
      return { ok: false, message }
    }
  }

  async status(): Promise<{ connected: boolean; message?: string }> {
    if (!this.getKey().trim()) return { connected: false, message: 'No API key configured.' }
    const result = await this.testKey(this.getKey())
    return { connected: result.ok, message: result.message }
  }

  async search(query: ModSearchQuery): Promise<{ results: ModResult[]; total: number }> {
    const contentType: ContentType = query.contentType ?? 'mod'
    const params = new URLSearchParams({
      gameId: String(MINECRAFT_GAME_ID),
      classId: String(CLASS_IDS[contentType]),
      searchFilter: query.query ?? '',
      gameVersion: query.gameVersion ?? '',
      index: String(query.offset ?? 0),
      pageSize: String(query.limit ?? 20),
      sortOrder: 'desc'
    })
    if (contentType === 'mod' && query.loader !== 'vanilla') {
      params.set('modLoaderType', String(LOADER_IDS[query.loader] ?? 0))
    }
    const sortField =
      query.sort === 'downloads'
        ? '6'
        : query.sort === 'updated'
          ? '3'
          : query.sort === 'newest'
            ? '3'
            : '2'
    params.set('sortField', sortField)
    if (query.category) params.set('categoryId', query.category)
    const response = await fetchJson<CfSearchResponse>(`${API}/mods/search?${params.toString()}`, {
      headers: this.headers()
    })
    return {
      results: response.data.map((mod) => this.mapMod(mod, contentType)),
      total: response.pagination.totalCount
    }
  }

  async featured(
    gameVersion: string,
    loader: LoaderKind,
    contentType: ContentType = 'mod'
  ): Promise<ModResult[]> {
    const result = await this.search({
      source: 'curseforge',
      contentType,
      gameVersion,
      loader,
      limit: 4,
      offset: 0,
      sort: 'downloads'
    })
    return result.results.map((mod) => ({ ...mod, featured: true }))
  }

  async getProject(
    id: string,
    gameVersion: string,
    loader: LoaderKind,
    descriptionOnly = false,
    contentType: ContentType = 'mod'
  ): Promise<ModProject> {
    const modResponse = await fetchJson<{ data: CfMod }>(`${API}/mods/${encodeURIComponent(id)}`, {
      headers: this.headers()
    })
    const mod = modResponse.data
    const versions = descriptionOnly ? [] : await this.getFiles(id, gameVersion, loader, contentType)
    let body = ''
    try {
      const descriptionResponse = await fetchJson<{ data: string }>(
        `${API}/mods/${encodeURIComponent(id)}/description`,
        { headers: this.headers() }
      )
      body = stripHtml(descriptionResponse.data ?? '')
    } catch {
      body = stripHtml(mod.summary)
    }
    return {
      result: this.mapMod(mod, contentType),
      description: stripHtml(mod.summary),
      body,
      gallery: (mod.screenshots ?? []).map((s) => s.url),
      websiteUrl: mod.links?.websiteUrl,
      sourceUrl: mod.links?.sourceUrl ?? mod.links?.issuesUrl,
      versions
    }
  }

  private async fetchRawFiles(
    modId: string,
    gameVersion?: string,
    loader?: LoaderKind,
    includeLoader = false
  ): Promise<CfFile[]> {
    const params = new URLSearchParams({ pageSize: '50' })
    if (gameVersion) params.set('gameVersion', gameVersion)
    if (includeLoader && loader && loader !== 'vanilla') {
      params.set('modLoaderType', String(LOADER_IDS[loader] ?? 0))
    }
    const response = await fetchJson<{ data: CfFile[] }>(
      `${API}/mods/${encodeURIComponent(modId)}/files?${params.toString()}`,
      { headers: this.headers() }
    )
    return response.data
      .filter((f) => f.isAvailable && f.fileStatus === 4)
      .sort((a, b) => new Date(b.fileDate).getTime() - new Date(a.fileDate).getTime())
  }

  async getFiles(
    modId: string,
    gameVersion: string,
    loader: LoaderKind,
    contentType: ContentType = 'mod'
  ): Promise<ModFile[]> {
    const includeLoader = contentType === 'mod'
    let files = await this.fetchRawFiles(modId, gameVersion, loader, includeLoader)
    if (files.length === 0 && contentType !== 'mod' && gameVersion) {
      files = await this.fetchRawFiles(modId, undefined, undefined, false)
    }
    return files.map((file) => this.mapFile(file))
  }

  async resolveFile(
    modId: string,
    gameVersion: string,
    loader: LoaderKind,
    fileId?: string,
    contentType: ContentType = 'mod'
  ): Promise<CfFile> {
    let file: CfFile | undefined
    if (fileId) {
      const response = await fetchJson<{ data: CfFile }>(
        `${API}/mods/${encodeURIComponent(modId)}/files/${encodeURIComponent(fileId)}`,
        { headers: this.headers() }
      )
      file = response.data
    } else {
      const files = await this.getFiles(modId, gameVersion, loader, contentType)
      const first = files[0]
      if (!first) {
        throw new Error(
          contentType === 'mod'
            ? `No CurseForge file is available for Minecraft ${gameVersion} on ${loader}.`
            : `No CurseForge file is available for Minecraft ${gameVersion}.`
        )
      }
      const response = await fetchJson<{ data: CfFile }>(
        `${API}/mods/${encodeURIComponent(modId)}/files/${first.id}`,
        { headers: this.headers() }
      )
      file = response.data
    }
    if (!file || !file.isAvailable) throw new Error('This CurseForge file is not available.')
    return file
  }

  async downloadUrl(modId: string, file: CfFile): Promise<string> {
    if (file.downloadUrl) return file.downloadUrl
    const response = await fetchJson<{ data: string | null }>(
      `${API}/mods/${encodeURIComponent(modId)}/files/${file.id}/download-url`,
      { headers: this.headers() }
    )
    if (!response.data) {
      throw new Error(
        'The author disabled third-party downloads for this file. Use “Open on CurseForge” to download it manually.'
      )
    }
    return response.data
  }

  async getModInfo(id: string): Promise<{ id: string; name: string; slug: string; iconUrl?: string }> {
    const response = await fetchJson<{ data: CfMod }>(`${API}/mods/${encodeURIComponent(id)}`, {
      headers: this.headers()
    })
    return {
      id: String(response.data.id),
      name: response.data.name,
      slug: response.data.slug,
      iconUrl: response.data.logo?.thumbnailUrl ?? undefined
    }
  }

  private mapMod(mod: CfMod, contentType: ContentType = 'mod'): ModResult {
    const loaders = new Set<string>()
    for (const index of mod.latestFilesIndexes ?? []) {
      if (index.modLoader === 1) loaders.add('forge')
      if (index.modLoader === 4) loaders.add('fabric')
      if (index.modLoader === 5) loaders.add('quilt')
      if (index.modLoader === 6) loaders.add('neoforge')
    }
    const gameVersions = [...new Set((mod.latestFilesIndexes ?? []).map((i) => i.gameVersion))]
    const urlSlug = URL_SLUGS[contentType]
    return {
      id: String(mod.id),
      source: 'curseforge',
      contentType,
      name: mod.name,
      slug: mod.slug,
      author: mod.authors?.[0]?.name ?? 'Community',
      summary: mod.summary,
      iconUrl: mod.logo?.thumbnailUrl ?? mod.logo?.url ?? undefined,
      downloads: mod.downloadCount,
      follows: 0,
      categories: (mod.categories ?? []).map((c) => c.name),
      loaders: [...loaders],
      gameVersions,
      updatedAt: mod.dateModified,
      projectUrl: mod.links?.websiteUrl ?? `https://www.curseforge.com/minecraft/${urlSlug}/${mod.slug}`
    }
  }

  private mapFile(file: CfFile): ModFile {
    const gameVersions = file.gameVersions?.filter((v) => /^\d/.test(v)) ?? []
    const loaders = (file.gameVersions ?? [])
      .map((v) => v.toLowerCase())
      .filter((v) => ['forge', 'fabric', 'quilt', 'neoforge'].includes(v))
    return {
      id: String(file.id),
      name: file.displayName,
      fileName: file.fileName,
      url: file.downloadUrl ?? undefined,
      size: file.fileLength,
      gameVersions,
      loaders,
      versionNumber: file.displayName,
      releaseType: file.releaseType === 2 ? 'beta' : file.releaseType === 3 ? 'alpha' : 'release',
      downloads: file.downloadCount,
      publishedAt: file.fileDate,
      dependencies: (file.dependencies ?? []).map((d) => ({
        projectId: String(d.modId),
        type: d.relationType === 3 ? 'required' : d.relationType === 2 ? 'optional' : 'embedded'
      }))
    }
  }
}
