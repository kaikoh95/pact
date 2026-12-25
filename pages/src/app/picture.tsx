import type { ImgHTMLAttributes } from "react"
import { useFile } from "../wire.ts"

export function Picture({ address, ...rest }: { address: string } & ImgHTMLAttributes<HTMLImageElement>) {
  const src = useFile(address)
  return src ? <img {...rest} src={src} alt="" /> : null
}
