/** What the person will see this browser called, on their Mac. */
export function nameOfThis(agent = navigator.userAgent) {
  const device = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) ? "iPad" : /Android/.test(agent) ? "Android" : /Macintosh/.test(agent) ? "a Mac" : /Windows/.test(agent) ? "Windows" : "a computer"
  const browser = /Edg/.test(agent) ? "Edge" : /Firefox|FxiOS/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "A browser"
  return `${browser} on ${device}`
}
