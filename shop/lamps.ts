export type LampId = "a" | "b" | "c"
export type Lamp = { id: LampId; name: string; cents: number; line: string; about: string; colours: string[] }

export const lamps: Lamp[] = [
  { id: "a", name: "Lamp A", cents: 2400, line: "A small dome desk lamp with a soft, low light.", about: "A spun steel shade on a slim stem. The light falls downward, so it stays out of your eyes. 31 cm tall.", colours: ["Oat", "Sage", "Charcoal"] },
  { id: "b", name: "Lamp B", cents: 1800, line: "A jointed desk lamp that points where you read.", about: "Two brass-capped joints that stay wherever you leave them. The head tilts and turns. 45 cm at full reach.", colours: ["Cream", "Clay", "Ink"] },
  { id: "c", name: "Lamp C", cents: 3100, line: "A lantern to carry from desk to table.", about: "Frosted glass in an oak frame. Charges by cable and lasts about ten hours. 28 cm tall.", colours: ["Oak", "Walnut"] },
]
export const lamp = (id: string | undefined) => lamps.find((l) => l.id === id)
