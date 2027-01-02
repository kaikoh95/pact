import { Component, type ReactNode } from "react"
import { Button } from "../look/button.tsx"
import { atHome, go } from "./router.tsx"

/** Without this around it, React takes the whole page away when one part of it fails, and an empty window says nothing. */
export class Caught extends Component<{ children: ReactNode; alone?: true; at?: string }, { failed: string | undefined }> {
  override state: { failed: string | undefined } = { failed: undefined }
  static getDerivedStateFromError(error: unknown) {
    return { failed: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }
  }
  override componentDidUpdate(before: { at?: string }) {
    if (before.at !== this.props.at && this.state.failed !== undefined) this.setState({ failed: undefined })
  }
  /** The whole window failed: it goes back to Now, once. Where Now itself fails, the reason stays. */
  override componentDidCatch() {
    if (!this.props.alone || atHome()) return
    go("/", true)
    this.setState({ failed: undefined })
  }
  override render() {
    const { failed } = this.state
    if (failed === undefined) return this.props.children
    const words = (
      <>
        <h1>Pact couldn’t show this page</h1>
        <p>Nothing you asked for is affected.</p>
        <p className="note failed-why">{failed}</p>
        <div className="buttons">
          <Button look="go" onClick={() => location.reload()}>
            Try again
          </Button>
          {!atHome() && <Button onClick={() => go("/")}>Go to Now</Button>}
        </div>
      </>
    )
    return this.props.alone ? <main className="alone">{words}</main> : <div className="alone" role="alert">{words}</div>
  }
}
