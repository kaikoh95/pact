/** What the person will see this browser called, on their Mac. */
// An iPhone's Home Screen copy stores its own keys, so it pairs on its own beside Safari, and the two names say which.
export function nameOfThis(agent = navigator.userAgent, homeScreen = (navigator as { standalone?: boolean }).standalone === true, fingers = navigator.maxTouchPoints) {
  // An iPad asks for pages as a Mac does.
  const device = /iPhone/.test(agent) ? "iPhone" : /iPad/.test(agent) || (/Macintosh/.test(agent) && fingers > 1) ? "iPad" : /Android/.test(agent) ? "Android" : /Macintosh/.test(agent) ? "a Mac" : /Windows/.test(agent) ? "Windows" : "a computer"
  const browser = /Edg/.test(agent) ? "Edge" : /Firefox|FxiOS/.test(agent) ? "Firefox" : /Chrome|CriOS/.test(agent) ? "Chrome" : /Safari/.test(agent) ? "Safari" : "A browser"
  if (device !== "iPhone" && device !== "iPad") return `${browser} on ${device}`
  return `${device}, ${homeScreen ? "Home Screen" : browser}`
}
