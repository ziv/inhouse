export type ProviderId = 'gmail'

/** A connected mailbox as the renderer sees it. Credentials never leave the main process. */
export interface Account {
  id: string
  provider: ProviderId
  email: string
  /** ISO 8601 timestamp */
  addedAt: string
}

export type ConnectErrorCode =
  | 'not_configured'
  | 'in_progress'
  | 'cancelled'
  | 'timeout'
  | 'access_denied'
  | 'missing_scope'
  | 'network'
  | 'unknown'

export type ConnectResult =
  | { ok: true; account: Account }
  | { ok: false; code: ConnectErrorCode; message: string }

/** What could be learned about this computer, used to pick a model size. */
export interface HardwareSummary {
  platform: string
  arch: string
  cpuModel: string
  cpuCores: number
  memoryBytes: number
  /** True on Apple Silicon, where the GPU shares system memory. */
  unifiedMemory: boolean
  gpuName: string | null
  /** Dedicated video memory. Only known for NVIDIA cards. */
  gpuMemoryBytes: number | null
  /** Free space on the disk that holds the models folder. */
  freeDiskBytes: number | null
}

/** A model from the built-in list that suits this computer. */
export interface ModelOption {
  id: string
  name: string
  maker: string
  /** Parameter count as the maker labels it, for example "4B". */
  parameters: string
  sizeBytes: number
  license: string
  licenseUrl: string
  /** Page describing the exact files that get downloaded. */
  sourceUrl: string
  summary: string
  recommended: boolean
  /** "tight" means it should work but this computer is below the suggested memory. */
  fit: 'good' | 'tight'
  /** Bytes already on disk from an earlier, unfinished download. */
  partialBytes: number
  enoughDisk: boolean
}

export interface ModelRecommendations {
  hardware: HardwareSummary
  /** One or two options, best match first. */
  options: ModelOption[]
  /** Explains a limited or cautious recommendation, when there is one. */
  note: string | null
}

export interface InstalledModel {
  id: string
  name: string
  maker: string
  sizeBytes: number
}

export interface DownloadProgress {
  modelId: string
  phase: 'downloading' | 'verifying'
  receivedBytes: number
  totalBytes: number
}

export type DownloadErrorCode =
  | 'unknown_model'
  | 'in_progress'
  | 'cancelled'
  | 'network'
  | 'disk_full'
  | 'checksum'
  | 'unknown'

export type DownloadResult =
  | { ok: true; model: InstalledModel }
  | { ok: false; code: DownloadErrorCode; message: string }

/** The API the preload script exposes to the renderer as `window.inhouse`. */
export interface InhouseApi {
  listAccounts(): Promise<Account[]>
  removeAccount(id: string): Promise<void>
  /** Opens Google's sign-in page in the system browser and resolves when the flow ends. */
  connectGmail(): Promise<ConnectResult>
  /** Aborts a sign-in started with `connectGmail`. */
  cancelConnect(): Promise<void>

  /** The model that is downloaded and ready, or null. */
  getInstalledModel(): Promise<InstalledModel | null>
  /** Inspects the hardware and returns the models that suit it. */
  getModelRecommendations(): Promise<ModelRecommendations>
  /** Downloads and verifies a model from the built-in list. Resumes an unfinished download. */
  downloadModel(id: string): Promise<DownloadResult>
  /** Pauses the running download. What was fetched so far is kept for next time. */
  cancelModelDownload(): Promise<void>
  /** Returns a function that stops listening. */
  onModelDownloadProgress(listener: (progress: DownloadProgress) => void): () => void

  quit(): Promise<void>
}

export const IPC = {
  listAccounts: 'accounts:list',
  removeAccount: 'accounts:remove',
  connectGmail: 'gmail:connect',
  cancelConnect: 'gmail:cancel-connect',
  getInstalledModel: 'models:installed',
  getModelRecommendations: 'models:recommendations',
  downloadModel: 'models:download',
  cancelModelDownload: 'models:cancel-download',
  modelDownloadProgress: 'models:download-progress',
  quit: 'app:quit'
} as const
