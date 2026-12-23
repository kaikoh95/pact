// A network between the meeting point and whoever dials it, which can be slow and can stop: a plain TCP pass-through.
import { connect, createServer, type AddressInfo, type Socket } from "node:net"

export type Side = "mac" | "browser"
type Way = { from: Socket; to: Socket; side: Side; towards: "meeting" | "them"; stopped: boolean }

export async function narrow() {
  let target = 0
  let rate = Infinity // bytes a second, in each direction of each connection
  const ways: Way[] = [], sockets = new Set<Socket>()
  const passed = { mac: { meeting: 0, them: 0 }, browser: { meeting: 0, them: 0 } }

  function carry(way: Way) {
    way.from.on("data", data => {
      passed[way.side][way.towards] += data.length
      way.to.write(data)
      // Reading stops while this much takes its time, so that what comes faster waits where it came from.
      if (rate === Infinity) return
      way.from.pause()
      setTimeout(() => { if (!way.stopped) way.from.resume() }, data.length / rate * 1000)
    })
  }
  const server = createServer(client => {
    client.once("data", (first: Buffer) => {
      const side: Side = String(first.subarray(0, 9)) === "GET /mac/" ? "mac" : "browser"
      const up = connect(target, "127.0.0.1")
      for (const socket of [client, up]) {
        sockets.add(socket)
        socket.on("error", () => {})
        socket.on("close", () => { sockets.delete(socket); client.destroy(); up.destroy() })
      }
      up.write(first)
      const on = { from: client, to: up, side, towards: "meeting" as const, stopped: false }
      const back = { from: up, to: client, side, towards: "them" as const, stopped: false }
      ways.push(on, back)
      carry(on)
      carry(back)
    })
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  return {
    at: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    passed,
    lead(to: string) { target = Number(new URL(to).port) },
    slow(bytesASecond: number) { rate = bytesASecond },
    /** Takes nothing more from the meeting point for this side, or nothing more from this side for the meeting point. */
    stop(side: Side, towards: Way["towards"], yes: boolean) {
      for (const way of ways) {
        if (way.side !== side || way.towards !== towards) continue
        way.stopped = yes
        if (yes) way.from.pause()
        else way.from.resume()
      }
    },
    close() {
      for (const socket of sockets) socket.destroy()
      server.close()
    },
  }
}
