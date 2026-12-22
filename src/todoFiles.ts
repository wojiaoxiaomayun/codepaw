import type { Attachment } from './draft'

// A single image can exceed the storage quota for the entire localStorage origin.
// Only open the attachment database when a todo actually has files or references.
function open() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('codepaw.todoFiles', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('files')
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(new Error('无法打开待办附件库'))
  })
}

async function transact<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('files', mode)
      const request = op(tx.objectStore('files'))
      tx.oncomplete = () => resolve(request.result)
      tx.onabort = () => reject(new Error('待办附件读写失败，请检查本机存储空间'))
    })
  } finally {
    db.close()
  }
}

export async function writeFiles(files: Attachment[]) {
  const id = crypto.randomUUID()
  const snapshot = files.map((f) => ({ ...f }))
  await transact('readwrite', (store) => store.add(snapshot, id))
  return { id, names: snapshot.map((f) => f.name) }
}

export async function readFiles(id: string): Promise<Attachment[]> {
  const files = await transact('readonly', (store) => store.get(id))
  if (!Array.isArray(files) || !files.length) throw new Error('找不到待办附件，未发送任务')
  return files
}

export function deleteFiles(id: string) {
  return transact('readwrite', (store) => store.delete(id))
}
