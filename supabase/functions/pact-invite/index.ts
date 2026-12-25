import { handleSecond } from "./handler.ts"

Deno.serve((request) => handleSecond(request, (name) => Deno.env.get(name)))
