import type {
  LoaderKind,
  ModFile,
  ModProject,
  ModResult,
  ModSearchQuery
} from '../../shared/types'
import { fetchJson } from './http'

const API = 'https://api.modrinth.com/v2'

interface SearchHit {
  project_id: string
  project_type: string
  slug: string
  title: string
  description: string
  categories: string[]
  client_side: string
  server_side: string
  downloads: number
  follows: number
  icon_url: string | null
  date_modified: string
  latest_version: string
  versions: string[]
  author?: string
  license?: string
}

interface SearchResponse {
  hits: SearchHit[]
  offset: number
  limit: number
  total_hits: number
}

interface ProjectResponse {
  id: string
  slug: string
  title: string
  description: string
  body: string
  categories: string[]
  additional_categories: string[]
  client_side: string
  server_side: string
  downloads: number
  followers: number
  icon_url: string | null
  date_modified: string
  game_versions: string[]
  loaders: string[]
  source_url: string | null
  issues_url: string | null
  wiki_url: string | null
  discord_url: string | null
  donation_urls: { id: string; platform: string; url: string }[] | null
  gallery: { url: string; featured: boolean; title: string | null; description: string | null }[]
  team: string
}

interface VersionFile {
  url: string
  filename: string
  size: number
  primary: boolean
  hashes?: Record<string, string>
}

interface TeamMember {
  role: string
  user: {
    username: string
  }
}

interface VersionResponse {
  id: string
  project_id: string
  name: string
  version_number: string
  version_type: string
  game_versions: string[]
  loaders: string[]
  date_published: string
  downloads: number
  files: VersionFile[]
  dependencies: {
    version_id: string | null
    project_id: string | null
    file_name: string | null
    dependency_type: 'required' | 'optional' | 'incompatible' | 'embedded'
  }[]
}

const CATEGORY_MAP: Record<string, string> = {
  optimization: 'optimization',
  adventure: 'adventure',
  decoration: 'decoration',
  economy: 'economy',
  equipment: 'equipment',
  food: 'food',
  'game-mechanics': 'game-mechanics',
  library: 'library',
  magic: 'magic',
  management: 'management',
  minigame: 'minigame',
  mobs: 'mobs',
  social: 'social',
  storage: 'storage',
  technology: 'technology',
  transportation: 'transportation',
  utility: 'utility',
  worldgen: 'worldgen'
}

export class ModrinthService {
  private authorCache = new Map<string, string>()

  async search(query: ModSearchQuery): Promise<{ results: ModResult[]; total: number }> {
    const facets: string[][] = [['project_type:mod']]
    if (query.gameVersion) facets.push([`versions:${query.gameVersion}`])
    if (query.loader !== 'vanilla') facets.push([`categories:${query.loader}`])
    if (query.category && CATEGORY_MAP[query.category]) facets.push([`categories:${query.category}`])
    const params = new URLSearchParams({
      query: query.query ?? '',
      limit: String(query.limit ?? 20),
      offset: String(query.offset ?? 0),
      index: query.sort && query.sort !== 'relevance' ? query.sort : 'relevance',
      facets: JSON.stringify(facets)
    })
    const data = await fetchJson<SearchResponse>(`${API}/search?${params.toString()}`)
    return {
      results: data.hits.map((hit) => this.mapHit(hit)),
      total: data.total_hits
    }
  }

  async featured(gameVersion: string, loader: LoaderKind): Promise<ModResult[]> {
    const facets: string[][] = [['project_type:mod']]
    if (gameVersion) facets.push([`versions:${gameVersion}`])
    if (loader !== 'vanilla') facets.push([`categories:${loader}`])
    const params = new URLSearchParams({
      query: '',
      limit: '4',
      offset: '0',
      index: 'downloads',
      facets: JSON.stringify(facets)
    })
    const data = await fetchJson<SearchResponse>(`${API}/search?${params.toString()}`)
    return data.hits.map((hit) => ({ ...this.mapHit(hit), featured: true }))
  }

  async getProject(
    id: string,
    gameVersion: string,
    loader: LoaderKind,
    descriptionOnly = false
  ): Promise<ModProject> {
    const project = await fetchJson<ProjectResponse>(`${API}/project/${encodeURIComponent(id)}`)
    const [author, versions] = await Promise.all([
      this.teamAuthor(project.team),
      descriptionOnly
        ? Promise.resolve([] as ModFile[])
        : this.getVersions(id, gameVersion, loader).then((files) => files.slice(0, 30))
    ])
    return {
      result: {
        id: project.id,
        source: 'modrinth',
        name: project.title,
        slug: project.slug,
        author,
        summary: project.description,
        iconUrl: project.icon_url ?? undefined,
        downloads: project.downloads,
        follows: project.followers,
        categories: [...project.categories, ...project.additional_categories],
        loaders: project.loaders,
        gameVersions: project.game_versions,
        updatedAt: project.date_modified,
        projectUrl: `https://modrinth.com/mod/${project.slug}`
      },
      description: project.description,
      body: project.body,
      gallery: (project.gallery ?? []).map((g) => g.url),
      websiteUrl: `https://modrinth.com/mod/${project.slug}`,
      sourceUrl: project.source_url ?? project.issues_url ?? undefined,
      versions
    }
  }

  async getProjectInfo(id: string): Promise<{ id: string; title: string; slug: string; iconUrl?: string; description: string }> {
    const project = await fetchJson<ProjectResponse>(`${API}/project/${encodeURIComponent(id)}`)
    return {
      id: project.id,
      title: project.title,
      slug: project.slug,
      iconUrl: project.icon_url ?? undefined,
      description: project.description
    }
  }

  async getVersions(projectId: string, gameVersion: string, loader: LoaderKind): Promise<ModFile[]> {
    const params = new URLSearchParams()
    if (gameVersion) params.set('game_versions', JSON.stringify([gameVersion]))
    if (loader !== 'vanilla') params.set('loaders', JSON.stringify([loader]))
    const url = `${API}/project/${encodeURIComponent(projectId)}/version${
      params.size ? `?${params.toString()}` : ''
    }`
    const versions = await fetchJson<VersionResponse[]>(url)
    return versions.map((v) => this.mapVersion(v))
  }

  async getVersion(versionId: string): Promise<VersionResponse> {
    return fetchJson<VersionResponse>(`${API}/version/${encodeURIComponent(versionId)}`)
  }

  async resolveFile(
    projectId: string,
    gameVersion: string,
    loader: LoaderKind,
    versionId?: string
  ): Promise<{ version: VersionResponse; file: VersionFile }> {
    if (versionId) {
      const version = await this.getVersion(versionId)
      const file = version.files.find((f) => f.primary) ?? version.files[0]
      if (!file) throw new Error('This Modrinth version has no downloadable file.')
      return { version, file }
    }
    const versions = await this.getVersions(projectId, gameVersion, loader)
    const version = versions[0]
    if (!version) {
      throw new Error(
        `No compatible version found for Minecraft ${gameVersion} on ${loader}. Try another project.`
      )
    }
    const raw = await this.getVersion(version.id)
    const file = raw.files.find((f) => f.primary) ?? raw.files[0]
    if (!file) throw new Error('This Modrinth version has no downloadable file.')
    return { version: raw, file }
  }

  private async teamAuthor(teamId: string): Promise<string> {
    if (!teamId) return 'Community'
    const cached = this.authorCache.get(teamId)
    if (cached) return cached
    try {
      const members = await fetchJson<TeamMember[]>(
        `${API}/team/${encodeURIComponent(teamId)}/members`
      )
      const lead =
        members.find((member) => /owner|project lead/i.test(member.role)) ?? members[0]
      const author = lead?.user?.username?.trim() || 'Community'
      this.authorCache.set(teamId, author)
      return author
    } catch {
      return 'Community'
    }
  }

  mapVersion(v: VersionResponse): ModFile {
    const file = v.files.find((f) => f.primary) ?? v.files[0]
    return {
      id: v.id,
      name: v.name,
      fileName: file?.filename ?? `${v.project_id}-${v.version_number}.jar`,
      url: file?.url,
      size: file?.size ?? 0,
      gameVersions: v.game_versions,
      loaders: v.loaders,
      versionNumber: v.version_number,
      releaseType:
        v.version_type === 'beta' ? 'beta' : v.version_type === 'alpha' ? 'alpha' : 'release',
      downloads: v.downloads,
      publishedAt: v.date_published,
      dependencies: v.dependencies.map((d) => ({
        projectId: d.project_id ?? '',
        versionId: d.version_id ?? undefined,
        type: d.dependency_type
      }))
    }
  }

  private mapHit(hit: SearchHit): ModResult {
    return {
      id: hit.project_id,
      source: 'modrinth',
      name: hit.title,
      slug: hit.slug,
      author: hit.author ?? 'Community',
      summary: hit.description,
      iconUrl: hit.icon_url ?? undefined,
      downloads: hit.downloads,
      follows: hit.follows,
      categories: hit.categories ?? [],
      loaders: hit.categories?.filter((c) => ['fabric', 'forge', 'neoforge', 'quilt'].includes(c)) ?? [],
      gameVersions: hit.versions ?? [],
      updatedAt: hit.date_modified,
      projectUrl: `https://modrinth.com/mod/${hit.slug}`
    }
  }
}
