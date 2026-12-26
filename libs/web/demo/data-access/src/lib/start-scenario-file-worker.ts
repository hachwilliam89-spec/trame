/** Le compilateur d'Angular reconnaît cette écriture, et construit le processus à part. */
export function startScenarioFileWorker(): Worker {
  return new Worker(new URL('./scenario-file.worker', import.meta.url), { type: 'module' });
}
