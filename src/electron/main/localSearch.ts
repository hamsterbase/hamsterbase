import { localize } from '@/base/locales/nls';
import { app } from 'electron';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { SearchIndexRequest, SearchIndexRows } from '@/core/localSearchStorage';

let worker: Worker | undefined;
let nextTicket = 0;
const pending = new Map<
  number,
  {
    resolve: (value: SearchIndexRows) => void;
    reject: (error: Error) => void;
  }
>();

function searchWorker() {
  if (worker) return worker;
  const resources = app.isPackaged
    ? path.join(process.resourcesPath, 'local-search')
    : path.join(app.getAppPath(), 'packages/local-search');
  const instance = new Worker(path.join(resources, 'desktop-worker.cjs'), {
    workerData: resources,
  });
  worker = instance;
  instance.on('message', ({ ticket, rows, error }) => {
    const task = pending.get(ticket);
    pending.delete(ticket);
    if (error) task?.reject(new Error(localize('search.localPartial'), { cause: error }));
    else task?.resolve(rows);
  });
  const stopped = (error: Error) => {
    if (worker !== instance) return;
    worker = undefined;
    for (const task of pending.values()) task.reject(error);
    pending.clear();
  };
  instance.on('error', stopped);
  instance.on('exit', () => stopped(new Error(localize('search.localPartial'))));
  return instance;
}

export function runLocalSearch(directory: string, request: SearchIndexRequest) {
  const instance = searchWorker();
  const ticket = ++nextTicket;
  return new Promise<SearchIndexRows>((resolve, reject) => {
    pending.set(ticket, { resolve, reject });
    instance.postMessage({ ticket, directory, request });
  });
}
