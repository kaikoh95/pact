// Where a browser keeps what it needs for each Mac it is paired with: in IndexedDB, under the Mac's meeting point.
// Its sign-in to the person's account is kept beside them, in the same way.
import type { Paired } from "./browser.ts"
import type { Account, Tokens } from "./passport.ts"

export type SignedIn = Account & { tokens: Tokens }

function store<T>(name: "macs" | "account", mode: IDBTransactionMode, use: (kept: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((done, fail) => {
    const opening = indexedDB.open("pact", 2)
    opening.onupgradeneeded = () => {
      const db = opening.result
      if (!db.objectStoreNames.contains("macs")) db.createObjectStore("macs", { keyPath: "meet" })
      if (!db.objectStoreNames.contains("account")) db.createObjectStore("account")
    }
    opening.onerror = () => fail(opening.error)
    opening.onsuccess = () => {
      const db = opening.result, transaction = db.transaction(name, mode), asked = use(transaction.objectStore(name))
      transaction.oncomplete = () => { db.close(); done(asked.result) }
      transaction.onabort = () => { db.close(); fail(transaction.error) }
    }
  })
}

export const keep = (paired: Paired) => store("macs", "readwrite", macs => macs.put(paired)).then(() => {})
export const kept = () => store("macs", "readonly", macs => macs.getAll() as IDBRequest<Paired[]>)
export const forget = (meet: string) => store("macs", "readwrite", macs => macs.delete(meet)).then(() => {})

export const signedIn = () => store("account", "readonly", account => account.get("me") as IDBRequest<SignedIn | undefined>)
export const keepSignedIn = (account: SignedIn) => store("account", "readwrite", kept => kept.put(account, "me")).then(() => {})
export const forgetSignedIn = () => store("account", "readwrite", account => account.delete("me")).then(() => {})
