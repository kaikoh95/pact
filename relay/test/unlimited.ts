// The meeting point without its limit on how often one address may come: a long run of tests comes from one address.
import worker, { Meeting } from "../worker.ts"

export { Meeting }
export default { fetch: (request: Request, env: Parameters<typeof worker.fetch>[1]) => worker.fetch(request, { ...env, LIMIT: undefined }) }
