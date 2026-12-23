// The P with a face and a gold full stop, then "act". To a screen reader it says Pact.
import full from "../../../site/public/assets/dot.webp"
import shut from "../../../site/public/assets/logo-shut.webp"
import letter from "../../../site/public/assets/logo.webp"

// The word is text and the P a picture, which WebKit would leave out of a frame rather than wait for.
const picture = new Image() // held on to, so that the one on the page needn't be fetched or read again
export function ready(): Promise<void> {
  picture.src = letter
  return picture.decode().catch(() => {}) // a picture that can't be had holds nothing up
}

export function Logo() {
  return (
    <span className="logo">
      <span className="hidden">Pact</span>
      <span className="word" aria-hidden="true">
        <span className="p">
          <img src={letter} alt="" decoding="sync" />
          <img className="shut" src={shut} alt="" decoding="sync" />
          <img className="stop" src={full} alt="" decoding="sync" />
        </span>
        <span>act</span>
      </span>
    </span>
  )
}
