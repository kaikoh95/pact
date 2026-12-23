import type { ImgHTMLAttributes } from "react"
import { useFile } from "../wire.ts"

/** A picture the service keeps. In the portal it has to come down the line first, so it may take a moment. */
export function Picture({ address, ...rest }: { address: string } & ImgHTMLAttributes<HTMLImageElement>) {
  const src = useFile(address)
  return src ? <img {...rest} src={src} alt="" /> : null
}
