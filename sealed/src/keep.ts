// Where a browser keeps what it needs for each Mac it is paired with: in IndexedDB, under the Mac's meeting point.
// Its sign-in to the person's account is kept beside them, in the same way.
//
// What a browser keeps as somebody's friend is in a database of its own. One browser can then be a Mac's second yes, or
// its person's own, and be let into a job there as a friend: two pairings with one Mac, each with its own keys and its
// own pass, in two places that share nothing. What was kept before there were friends is where it was, and is read as it was.
import type { Paired } from "./browser.ts"
import type { Account, Tokens } from "./passport.ts"

export type SignedIn = Account & { tokens: Tokens }

/** Which of the two places a pairing is kept in: a friend's, or everything else, as ever. */
export const placeOf = (paired: Pick<Paired, "known">): "friends" | "macs" => (paired.known ? "friends" : "macs")
/** What a page names a pairing by. A Mac's meeting point, as ever, and another name for being a friend at that Mac. */
export const idOf = (paired: Pick<Paired, "known" | "meet">): string => (paired.known ? `friend.${paired.meet}` : paired.meet)

function store<T>(name: "macs" | "account" | "friends" | "ties", mode: IDBTransactionMode, use: (kept: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((done, fail) => {
    const friends = name === "friends"
    const opening = name === "ties" ? indexedDB.open("pact.ties", 1) : friends ? indexedDB.open("pact.friends", 1) : indexedDB.open("pact", 2)
    opening.onupgradeneeded = () => {
      const db = opening.result
      if (name === "ties") return void db.createObjectStore("ties", { keyPath: "tie" })
      if (friends) return void db.createObjectStore("friends", { keyPath: "meet" })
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

export const keep = (paired: Paired) => store(placeOf(paired), "readwrite", macs => macs.put(paired)).then(() => {})
/** The Macs this browser is paired with: its person's own, and those it says a second yes for. Never a friend's. */
export const kept = () => store("macs", "readonly", macs => macs.getAll() as IDBRequest<Paired[]>).then(all => all.filter(one => !one.known))
export const forget = (meet: string) => store("macs", "readwrite", macs => macs.delete(meet)).then(() => {})
/** The Macs whose person this browser's person is a friend of. Each is let in there only for a visit. */
export const keptAsFriend = () => store("friends", "readonly", macs => macs.getAll() as IDBRequest<Paired[]>).then(all => all.filter(one => one.known === true && one.as === "friend"))
export const forgetFriend = (meet: string) => store("friends", "readwrite", macs => macs.delete(meet)).then(() => {})

export const signedIn = () => store("account", "readonly", account => account.get("me") as IDBRequest<SignedIn | undefined>)
export const keepSignedIn = (account: SignedIn) => store("account", "readwrite", kept => kept.put(account, "me")).then(() => {})
export const forgetSignedIn = () => store("account", "readwrite", account => account.delete("me")).then(() => {})

/** The keys this browser made for one link between its account and someone who invited it: one set to be let into a
 *  job as their friend, one to say a second yes, each with its own pass, and a key that a circle's invitation is sealed
 *  to. Only the public halves leave this browser. */
export type Keyset = { pass: string; me: { secret: string; public: string }; sign: { key: string; secret: string } }
export type TieKept = { tie: string; friend: Keyset; second: Keyset; circle?: { secret: string; public: string } }
export const keptTies = () => store("ties", "readonly", ties => ties.getAll() as IDBRequest<TieKept[]>)
export const keepTie = (tie: TieKept) => store("ties", "readwrite", ties => ties.put(tie)).then(() => {})
export const forgetTie = (tie: string) => store("ties", "readwrite", ties => ties.delete(tie)).then(() => {})
