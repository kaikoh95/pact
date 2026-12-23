// The P with a face and a gold full stop, then "act". To a screen reader it says Pact.
import full from "../../../site/public/assets/dot.webp"
import shut from "../../../site/public/assets/logo-shut.webp"
import letter from "../../../site/public/assets/logo.webp"

export function Logo() {
  return (
    <span className="logo">
      <span className="hidden">Pact</span>
      <span className="word" aria-hidden="true">
        <span className="p">
          <img src={letter} alt="" />
          <img className="shut" src={shut} alt="" />
          <img className="stop" src={full} alt="" />
        </span>
        <span>act</span>
      </span>
    </span>
  )
}
