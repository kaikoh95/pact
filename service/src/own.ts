const here = /^(localhost|.*\.localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1?\]|\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\])$/

export function ownAddress(address: string, port: number, portal?: string): boolean {
  if (!URL.canParse(address)) return false
  const url = new URL(address)
  if (portal && URL.canParse(portal) && url.origin === new URL(portal).origin) return true
  return Number(url.port) === port && here.test(url.hostname.replace(/\.+$/, ""))
}
