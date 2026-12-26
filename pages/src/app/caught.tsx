import { Component, type ReactNode } from "react"
import { Button } from "../look/button.tsx"

/** Without this around it, React takes the whole page away when one part of it fails, and an empty window says nothing. */
export class Caught extends Component<{ children: ReactNode; alone?: true }, { failed?: string }> {
  override state: { failed?: string } = {}
  static getDerivedStateFromError(error: unknown) {
    return { failed: error instanceof Error ? `${error.name}: ${error.message}` : String(error) }
  }
  override render() {
    const { failed } = this.state
    if (failed === undefined) return this.props.children
    const words = (
      <>
        <h1>Pact couldn’t show this page</h1>
        <p>Nothing you asked for is affected.</p>
        <p className="note failed-why">{failed}</p>
        <Button look="go" onClick={() => location.reload()}>
          Try again
        </Button>
      </>
    )
    return this.props.alone ? <main className="alone">{words}</main> : <div className="alone" role="alert">{words}</div>
  }
}
