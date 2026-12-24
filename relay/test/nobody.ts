// For tests of one part of the Mac's browsers: no second yes, and nothing of the person's own that a browser asks for.
export const nobody = {
  mine: { person: "person", name: () => "Ana", limits: async () => {}, answer: () => {}, signed: () => false },
  second: { now: () => undefined, set: () => {}, watch: () => () => {}, answer: () => {}, called: { get: () => undefined, put: () => {} } },
}
