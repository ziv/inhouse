import type {
  AnalysisStatus,
  AnalyzedMessage,
  ChatSettings,
  ExportResult,
  ImportResult,
  SaveDefinitionResult,
  TryEvent
} from './analysis'
import type {
  ChatEvent,
  ChatRequest,
  MailCursor,
  MailDetail,
  MailFilter,
  MailPage
} from './mail'
import type { Definition } from './schema'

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

/**
 * Which Google Cloud OAuth client sign-in goes through: the person's own, the
 * one this build came with, or none yet.
 */
export interface GoogleClientInfo {
  source: 'own' | 'built-in' | 'none'
  /** The ID of the person's own client. Null for the other sources. */
  clientId: string | null
  /** Whether this build came with a client to fall back on. */
  hasBuiltIn: boolean
}

export type GoogleClientResult =
  | { ok: true; info: GoogleClientInfo }
  | { ok: false; message: string }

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

/** A model from the built-in list, whether or not it suits this computer or is downloaded. */
export interface LibraryModel extends ModelOption {
  /** Downloaded and verified. */
  installed: boolean
  /** The one the app uses. */
  active: boolean
}

export interface ModelLibrary {
  hardware: HardwareSummary
  models: LibraryModel[]
}

export type UseModelResult =
  | { ok: true; model: InstalledModel }
  /** `needs_confirmation`: switching deletes answers and the call did not say that is understood. */
  | { ok: false; reason: 'needs_confirmation' | 'not_installed'; message: string }

export type DeleteModelResult = { ok: true } | { ok: false; message: string }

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

/** How far back to download mail. */
export type SyncRange = 'day' | 'week' | 'month' | 'year' | 'decade' | 'all'

export const SYNC_RANGES: readonly SyncRange[] = ['day', 'week', 'month', 'year', 'decade', 'all']

/**
 * How many messages a minute one mailbox can be downloaded at. Gmail allows
 * each user 6,000 quota units a minute and a full message costs 60, which is
 * 100 a minute; this stays a little under that.
 */
export const DOWNLOAD_RATE_PER_MINUTE = 90

/** Where the download of one mailbox stands. */
export interface SyncStatus {
  accountId: string
  range: SyncRange
  /** "listing" collects the ids of matching messages; "downloading" fetches their content. */
  phase: 'listing' | 'downloading' | 'done'
  /** Work is happening right now. */
  running: boolean
  /** Paused by the person. Stays paused across restarts until resumed. */
  paused: boolean
  /** Why it stopped, when it stopped on its own. */
  error: string | null
  /** The Google sign-in is no longer valid, so retrying will not help. */
  needsSignIn: boolean
  /** Messages found in the chosen range so far. */
  found: number
  /** Messages whose content is stored locally. */
  downloaded: number
  /** How far back the download reaches, in epoch ms; null means all mail. */
  since: number | null
  /** When the mailbox was last gone through to the end, in epoch ms; null if never yet. */
  checkedAt: number | null
}

/** The API the preload script exposes to the renderer as `window.inhouse`. */
export interface InhouseApi {
  listAccounts(): Promise<Account[]>
  removeAccount(id: string): Promise<void>
  /** Opens Google's sign-in page in the system browser and resolves when the flow ends. */
  connectGmail(): Promise<ConnectResult>
  /** Aborts a sign-in started with `connectGmail`. */
  cancelConnect(): Promise<void>
  getGoogleClient(): Promise<GoogleClientInfo>
  /** Uses the person's own Google client for sign-in. Refused while a mailbox is connected. */
  saveGoogleClient(clientId: string, clientSecret: string): Promise<GoogleClientResult>
  /** Forgets the person's own client. Refused while a mailbox is connected. */
  removeGoogleClient(): Promise<GoogleClientResult>

  /** The model that is downloaded and ready, or null. */
  getInstalledModel(): Promise<InstalledModel | null>
  /** Inspects the hardware and returns the models that suit it. */
  getModelRecommendations(): Promise<ModelRecommendations>
  /**
   * Downloads and verifies a model from the built-in list. Resumes an unfinished
   * download. The model is put to use only when none was in use before.
   */
  downloadModel(id: string): Promise<DownloadResult>
  /** Every model in the built-in list. */
  listModels(): Promise<ModelLibrary>
  /** Switches to a downloaded model. Deletes every answer the other model gave. */
  useModel(id: string, confirmDelete: boolean): Promise<UseModelResult>
  /** Deletes the file of a model that is not in use. */
  deleteModel(id: string): Promise<DeleteModelResult>
  /** Pauses the running download. What was fetched so far is kept for next time. */
  cancelModelDownload(): Promise<void>
  /** Returns a function that stops listening. */
  onModelDownloadProgress(listener: (progress: DownloadProgress) => void): () => void

  /** One entry for every mailbox whose history range has been chosen. */
  getSyncStatuses(): Promise<SyncStatus[]>
  /** Chooses the range for a mailbox and starts downloading its mail. */
  /**
   * Downloads the mail in this range. For a mailbox that already has mail, the
   * download reaches further back and never forgets what it has.
   */
  startSync(accountId: string, range: SyncRange): Promise<SyncStatus>
  /**
   * Looks for mail that arrived since the last download, in one mailbox or,
   * without an id, in all of them. Mailboxes still downloading are left alone.
   */
  checkNewMail(accountId?: string): Promise<void>
  /**
   * Deletes all downloaded mail and every answer about it, for every mailbox.
   * The mailboxes stay connected; each needs a range chosen again.
   */
  clearMail(): Promise<void>
  pauseSync(accountId: string): Promise<void>
  /** Continues a paused or failed download. */
  resumeSync(accountId: string): Promise<void>
  /** Returns a function that stops listening. */
  onSyncProgress(listener: (status: SyncStatus) => void): () => void

  /** How far the local model has got through the downloaded mail. */
  getAnalysisStatus(): Promise<AnalysisStatus>
  /** The messages analyzed most recently, newest first. */
  getRecentAnalyses(): Promise<AnalyzedMessage[]>
  pauseAnalysis(): Promise<void>
  /** Continues a paused or failed analysis. */
  resumeAnalysis(): Promise<void>
  /** Returns a function that stops listening. */
  onAnalysisProgress(listener: (status: AnalysisStatus) => void): () => void
  /** Clears the one-time notice in the analysis status. */
  dismissAnalysisNotice(): Promise<void>

  /** What the model is asked about every message. */
  getDefinition(): Promise<Definition>
  /**
   * Saves a draft. When it alters what the model is asked, all answers are
   * deleted, and the call is refused unless `confirmDelete` is true.
   */
  saveDefinition(draft: Definition, confirmDelete: boolean): Promise<SaveDefinitionResult>
  /** Called whenever a definition has been saved. Returns a function that stops listening. */
  onDefinitionChanged(listener: (definition: Definition) => void): () => void
  /** Asks a draft's questions about a few recent messages. Results arrive through `onTryEvent`. */
  tryDefinition(draft: Definition): Promise<number>
  cancelTry(): Promise<void>
  /** Returns a function that stops listening. */
  onTryEvent(listener: (event: TryEvent) => void): () => void
  /** Writes a draft to a file the person chooses. */
  exportDefinition(draft: Definition): Promise<ExportResult>
  /** Reads a definition from a file the person chooses. Saves nothing. */
  importDefinition(): Promise<ImportResult>

  getChatSettings(): Promise<ChatSettings>
  /** Returns the settings as stored, with out-of-range values pulled back in. */
  saveChatSettings(settings: ChatSettings): Promise<ChatSettings>

  /** A page of downloaded messages matching the filter, newest first. */
  listMail(filter: MailFilter, cursor: MailCursor | null): Promise<MailPage>
  /** How many downloaded messages match the filter. */
  countMail(filter: MailFilter): Promise<number>
  /** One whole message for reading, or null if it is no longer stored. */
  getMail(accountId: string, id: string): Promise<MailDetail | null>
  /** Asks the model about the mail the filter shows. The answer arrives through `onChatEvent`. */
  askMail(request: ChatRequest): Promise<number>
  /** Stops an answer that is being written. */
  cancelChat(id: number): Promise<void>
  /** Returns a function that stops listening. */
  onChatEvent(listener: (event: ChatEvent) => void): () => void

  quit(): Promise<void>
}

export const IPC = {
  listAccounts: 'accounts:list',
  removeAccount: 'accounts:remove',
  connectGmail: 'gmail:connect',
  cancelConnect: 'gmail:cancel-connect',
  getGoogleClient: 'google-client:get',
  saveGoogleClient: 'google-client:save',
  removeGoogleClient: 'google-client:remove',
  getInstalledModel: 'models:installed',
  getModelRecommendations: 'models:recommendations',
  downloadModel: 'models:download',
  cancelModelDownload: 'models:cancel-download',
  modelDownloadProgress: 'models:download-progress',
  listModels: 'models:list',
  useModel: 'models:use',
  deleteModel: 'models:delete',
  getSyncStatuses: 'sync:statuses',
  startSync: 'sync:start',
  checkNewMail: 'sync:new',
  clearMail: 'mail:clear',
  pauseSync: 'sync:pause',
  resumeSync: 'sync:resume',
  syncProgress: 'sync:progress',
  getAnalysisStatus: 'analysis:status',
  getRecentAnalyses: 'analysis:recent',
  pauseAnalysis: 'analysis:pause',
  resumeAnalysis: 'analysis:resume',
  analysisProgress: 'analysis:progress',
  dismissAnalysisNotice: 'analysis:dismiss-notice',
  getDefinition: 'definition:get',
  saveDefinition: 'definition:save',
  definitionChanged: 'definition:changed',
  tryDefinition: 'definition:try',
  cancelTry: 'definition:cancel-try',
  tryEvent: 'definition:try-event',
  exportDefinition: 'definition:export',
  importDefinition: 'definition:import',
  getChatSettings: 'chat-settings:get',
  saveChatSettings: 'chat-settings:save',
  listMail: 'mail:list',
  countMail: 'mail:count',
  getMail: 'mail:get',
  askMail: 'chat:ask',
  cancelChat: 'chat:cancel',
  chatEvent: 'chat:event',
  quit: 'app:quit'
} as const
