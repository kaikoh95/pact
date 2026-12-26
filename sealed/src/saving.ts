// The pieces of a recording that is being saved in this browser, so that saving goes on where it was after the page was
// closed. They are on the disk of the phone, and go once the recording is saved, its Mac is forgotten or they are old.
export type Begun = { total: number; type: string; pieces: number[]; bytes: number }
type File = { key: string; meet: string; stamp: string; total: number; type: string; at: number }
type Piece = { key: string; i: number; bytes: Blob; size: number }

function run<T>(use: (files: IDBObjectStore, pieces: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((done, fail) => {
    const opening = indexedDB.open("pact.saving", 1)
    opening.onupgradeneeded = () => {
      opening.result.createObjectStore("files", { keyPath: "key" })
      opening.result.createObjectStore("pieces", { keyPath: ["key", "i"] })
    }
    opening.onerror = () => fail(opening.error)
    opening.onsuccess = () => {
      const db = opening.result, both = db.transaction(["files", "pieces"], "readwrite")
      const asked = use(both.objectStore("files"), both.objectStore("pieces"))
      both.oncomplete = () => { db.close(); done(asked?.result) }
      both.onabort = () => { db.close(); fail(both.error) }
    }
  })
}
const all = (key: string) => IDBKeyRange.bound([key], [key, []])

export function saving(meet: string, name: string) {
  const key = `${meet} ${name}`
  return {
    /** What is here of the file with this stamp. Without a stamp: of whichever is here. */
    async begun(stamp?: string): Promise<Begun | undefined> {
      const file = await run<File | undefined>(files => files.get(key))
      if (!file || stamp !== undefined && file.stamp !== stamp) return
      const pieces = (await run<Piece[]>((_, pieces) => pieces.getAll(all(key))))!
      return { total: file.total, type: file.type, pieces: pieces.map(one => one.i), bytes: pieces.reduce((sum, one) => sum + one.size, 0) }
    },
    begin: async (stamp: string, total: number, type: string) => void await run((files, pieces) => {
      pieces.delete(all(key))
      files.put({ key, meet, stamp, total, type, at: Date.now() } satisfies File)
    }),
    put: async (i: number, bytes: Uint8Array<ArrayBuffer>) => void await run((_, pieces) => void pieces.put({ key, i, bytes: new Blob([bytes]), size: bytes.length } satisfies Piece)),
    all: async (): Promise<Blob[]> => (await run<Piece[]>((_, pieces) => pieces.getAll(all(key))))!.map(one => one.bytes),
    clear: async () => void await run((files, pieces) => { files.delete(key); pieces.delete(all(key)) }),
  }
}
export type Saving = ReturnType<typeof saving>

export async function forgetSaving(which: { meet: string } | { before: number }): Promise<void> {
  for (const file of (await run<File[]>(files => files.getAll()))!)
    if ("meet" in which ? file.meet === which.meet : file.at < which.before) await run((files, pieces) => { files.delete(file.key); pieces.delete(all(file.key)) })
}
