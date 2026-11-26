// @ts-nocheck -- ported prototype code; written for looser compiler settings than this project.
import type { TicketingSnapshot } from './TicketingService';

const DB_NAME = 'covert-tickets-mock';
const STORE_NAME = 'runtime';
const SNAPSHOT_KEY = 'snapshot-v1';

let memorySnapshot: TicketingSnapshot | null = null;

function supported() {
  return typeof window !== 'undefined' && 'indexedDB' in window;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readMockSnapshot(): Promise<TicketingSnapshot | null> {
  if (!supported()) return memorySnapshot ? structuredClone(memorySnapshot) : null;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).get(SNAPSHOT_KEY);
    request.onsuccess = () => resolve((request.result as TicketingSnapshot | undefined) ?? null);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
}

export async function writeMockSnapshot(snapshot: TicketingSnapshot): Promise<void> {
  memorySnapshot = structuredClone(snapshot);
  if (!supported()) return;
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(snapshot, SNAPSHOT_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

export async function clearMockSnapshot(): Promise<void> {
  memorySnapshot = null;
  if (!supported()) return;
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(SNAPSHOT_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

