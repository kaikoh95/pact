/** The next Mac of the person to look for when the one this browser went to is away. None once each was tried. */
export function nextOwn(own: string[], current: string, tried: string[]): string | undefined {
  return own.find((meet) => meet !== current && !tried.includes(meet))
}
