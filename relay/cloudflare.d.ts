// Only what worker.ts uses of Cloudflare's runtime, so that the types can be checked without another package.
declare class WebSocketPair { 0: WebSocket; 1: WebSocket }
declare class WebSocketRequestResponsePair { constructor(request: string, response: string) }
interface ResponseInit { webSocket?: WebSocket }
interface WebSocket { accept(): void; serializeAttachment(value: unknown): void; deserializeAttachment(): unknown }

interface DurableObjectState {
  acceptWebSocket(ws: WebSocket, tags: string[]): void
  getWebSockets(tag?: string): WebSocket[]
  setWebSocketAutoResponse(pair: WebSocketRequestResponsePair): void
  storage: {
    sql: { exec<T>(query: string, ...bindings: (string | number)[]): { toArray(): T[] } }
    setAlarm(at: number): Promise<void>
  }
}
interface DurableObjectNamespace {
  idFromName(name: string): unknown
  get(id: unknown): { fetch(request: Request): Promise<Response> }
}

declare module "cloudflare:workers" {
  export class DurableObject<Env = unknown> {
    constructor(ctx: DurableObjectState, env: Env)
    protected ctx: DurableObjectState
    protected env: Env
  }
}
