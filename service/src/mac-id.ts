const AT = "@"

/** A job or a question of another Mac of the person is named by that Mac's id here, "@", and the id it has there. */
export const farId = (mac: string, id: string): string => `${mac}${AT}${id}`
export function farOf(id: unknown): { mac: string; id: string } | undefined {
  if (typeof id !== "string") return
  const at = id.indexOf(AT)
  return at > 0 && at < id.length - 1 ? { mac: id.slice(0, at), id: id.slice(at + 1) } : undefined
}
