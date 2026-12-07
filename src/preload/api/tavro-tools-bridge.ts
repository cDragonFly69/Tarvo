import { ipcRenderer } from 'electron'
import type {
  ImageApiProfile,
  ImageApiProfileInput,
  ImageApiProfileRef,
  ImageApiProviders
} from '../../shared/tavro-tools/image-api-contract'
import type {
  ImageStudioAccount,
  ImageStudioJob,
  ImageStudioStartInput,
  StudioImageBytes
} from '../../shared/tavro-tools/image-studio-contract'
import type {
  KnowledgeCardDetails,
  KnowledgeImportResult,
  KnowledgeRevisionText,
  KnowledgeSaveInput,
  KnowledgeSearchInput,
  KnowledgeSearchResult
} from '../../shared/tavro-tools/knowledge-contract'

export type TavroToolsApi = {
  imageApiProfiles: () => Promise<ImageApiProfile[]>
  imageApiSave: (input: ImageApiProfileInput) => Promise<ImageApiProfile>
  imageApiDelete: (input: ImageApiProfileRef) => Promise<void>
  imageApiProviders: () => Promise<ImageApiProviders>
  knowledgeSearch: (input: KnowledgeSearchInput) => Promise<KnowledgeSearchResult>
  knowledgeRead: (id: string) => Promise<KnowledgeCardDetails>
  knowledgeSave: (input: KnowledgeSaveInput) => Promise<KnowledgeCardDetails>
  knowledgeSource: (cardId: string, entryId: string) => Promise<string>
  knowledgeRevision: (cardId: string, entryId: string) => Promise<KnowledgeRevisionText>
  knowledgeImport: () => Promise<KnowledgeImportResult | null>
  imageAccounts: () => Promise<ImageStudioAccount[]>
  imageJobs: () => Promise<ImageStudioJob[]>
  imageStart: (input: ImageStudioStartInput) => Promise<ImageStudioJob>
  imageCancel: (id: string) => Promise<void>
  imageDeleteJob: (id: string) => Promise<void>
  imageFile: (jobId: string, imageId: string, revision: string) => Promise<StudioImageBytes>
  imageCopyToClipboard: (jobId: string, imageId: string, revision: string) => Promise<void>
  imageRevealInFinder: (jobId: string, imageId: string, revision: string) => Promise<string>
}

export const tavroToolsApi: TavroToolsApi = {
  imageApiProfiles: () => ipcRenderer.invoke('tavroTools:imageApiProfiles'),
  imageApiSave: (input) => ipcRenderer.invoke('tavroTools:imageApiSave', input),
  imageApiDelete: (input) => ipcRenderer.invoke('tavroTools:imageApiDelete', input),
  imageApiProviders: () => ipcRenderer.invoke('tavroTools:imageApiProviders'),
  knowledgeSearch: (input) => ipcRenderer.invoke('tavroTools:knowledgeSearch', input),
  knowledgeRead: (id) => ipcRenderer.invoke('tavroTools:knowledgeRead', id),
  knowledgeSave: (input) => ipcRenderer.invoke('tavroTools:knowledgeSave', input),
  knowledgeSource: (cardId, entryId) =>
    ipcRenderer.invoke('tavroTools:knowledgeSource', { cardId, entryId }),
  knowledgeRevision: (cardId, entryId) =>
    ipcRenderer.invoke('tavroTools:knowledgeRevision', { cardId, entryId }),
  knowledgeImport: () => ipcRenderer.invoke('tavroTools:knowledgeImport'),
  imageAccounts: () => ipcRenderer.invoke('tavroTools:imageAccounts'),
  imageJobs: () => ipcRenderer.invoke('tavroTools:imageJobs'),
  imageStart: (input) => ipcRenderer.invoke('tavroTools:imageStart', input),
  imageCancel: (id) => ipcRenderer.invoke('tavroTools:imageCancel', id),
  imageDeleteJob: (id) => ipcRenderer.invoke('tavroTools:imageDeleteJob', id),
  imageFile: (jobId, imageId, revision) =>
    ipcRenderer.invoke('tavroTools:imageFile', { jobId, imageId, revision }),
  imageCopyToClipboard: (jobId, imageId, revision) =>
    ipcRenderer.invoke('tavroTools:imageCopyToClipboard', { jobId, imageId, revision }),
  imageRevealInFinder: (jobId, imageId, revision) =>
    ipcRenderer.invoke('tavroTools:imageRevealInFinder', { jobId, imageId, revision })
}
