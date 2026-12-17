import { installWorkerSendLedger } from '../worker-threads/worker-send-ledger'
import { parentPort, workerData } from 'node:worker_threads'
import { executeQuery } from './database-query'
installWorkerSendLedger('tavro-code-database')
void executeQuery(workerData).then(
  (data) => parentPort?.postMessage(data),
  () => parentPort?.postMessage(null)
)
