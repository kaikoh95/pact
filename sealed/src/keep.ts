// Where a browser keeps what it needs for each Mac it is paired with: in IndexedDB, under the Mac's meeting point.
import type { Paired } from "./browser.ts"

function store<T>(mode: IDBTransactionMode, use: (macs: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((done, fail) => {
    const opening = indexedDB.open("pact", 1)
    opening.onupgradeneeded = () => { opening.result.createObjectStore("macs", { keyPath: "meet" }) }
    opening.onerror = () => fail(opening.error)
    opening.onsuccess = () => {
      const db = opening.result, transaction = db.transaction("macs", mode), asked = use(transaction.objectStore("macs"))
      transaction.oncomplete = () => { db.close(); done(asked.result) }
      transaction.onabort = () => { db.close(); fail(transaction.error) }
    }
  })
}

export const keep = (paired: Paired) => store("readwrite", macs => macs.put(paired)).then(() => {})
export const kept = () => store("readonly", macs => macs.getAll() as IDBRequest<Paired[]>)
export const forget = (meet: string) => store("readwrite", macs => macs.delete(meet)).then(() => {})
