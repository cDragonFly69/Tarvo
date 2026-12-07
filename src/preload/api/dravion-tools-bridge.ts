import { ipcRenderer } from 'electron'
import type {
  ImageApiProfile,
  ImageApiProfileInput,
  ImageApiProfileRef,
  ImageApiProviders
} from '../../shared/dravion-tools/image-api-contract'
import type {
  ImageStudioAccount,
  ImageStudioJob,
  ImageStudioStartInput,
  StudioImageBytes
} from '../../shared/dravion-tools/image-studio-contract'
import type {
  KnowledgeCardDetails,
  KnowledgeImportResult,
  KnowledgeRevisionText,
  KnowledgeSaveInput,
  KnowledgeSearchInput,
  KnowledgeSearchResult
} from '../../shared/dravion-tools/knowledge-contract'

export type DravionToolsApi = {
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
  imageFile: (jobId: string, imageId: string, revision: string) => Promise<StudioImageBytes>
}

export const dravionToolsApi: DravionToolsApi = {
  imageApiProfiles: () => ipcRenderer.invoke('dravionTools:imageApiProfiles'),
  imageApiSave: (input) => ipcRenderer.invoke('dravionTools:imageApiSave', input),
  imageApiDelete: (input) => ipcRenderer.invoke('dravionTools:imageApiDelete', input),
  imageApiProviders: () => ipcRenderer.invoke('dravionTools:imageApiProviders'),
  knowledgeSearch: (input) => ipcRenderer.invoke('dravionTools:knowledgeSearch', input),
  knowledgeRead: (id) => ipcRenderer.invoke('dravionTools:knowledgeRead', id),
  knowledgeSave: (input) => ipcRenderer.invoke('dravionTools:knowledgeSave', input),
  knowledgeSource: (cardId, entryId) =>
    ipcRenderer.invoke('dravionTools:knowledgeSource', { cardId, entryId }),
  knowledgeRevision: (cardId, entryId) =>
    ipcRenderer.invoke('dravionTools:knowledgeRevision', { cardId, entryId }),
  knowledgeImport: () => ipcRenderer.invoke('dravionTools:knowledgeImport'),
  imageAccounts: () => ipcRenderer.invoke('dravionTools:imageAccounts'),
  imageJobs: () => ipcRenderer.invoke('dravionTools:imageJobs'),
  imageStart: (input) => ipcRenderer.invoke('dravionTools:imageStart', input),
  imageCancel: (id) => ipcRenderer.invoke('dravionTools:imageCancel', id),
  imageFile: (jobId, imageId, revision) =>
    ipcRenderer.invoke('dravionTools:imageFile', { jobId, imageId, revision })
}
