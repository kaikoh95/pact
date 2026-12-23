// The person's choices about how Pact looks, put on the page's root, and the one round button for the theme.
import { useEffect, useSyncExternalStore } from "react"
import type { Settings } from "../../../service/src/contract.ts"
import { send, useView } from "../line.ts"
import { useAction } from "./action.ts"
import { Problem } from "./button.tsx"
import { Icon } from "./icon.tsx"
import { Menu } from "./menu.tsx"

type Look = Pick<Settings, "theme" | "stillness" | "largerText">
const KEPT = "pact.look"
const NAMES = { light: "Light", dark: "Dark", system: "System" } as const

function apply({ theme, stillness, largerText }: Look) {
  const root = document.documentElement
  if (theme === "system") delete root.dataset.theme
  else root.dataset.theme = theme
  root.toggleAttribute("data-still", stillness)
  root.toggleAttribute("data-larger", largerText)
}

// What was chosen last time is in place before the first paint, so the page never flashes the other theme.
try {
  const kept = localStorage.getItem(KEPT)
  if (kept) apply(JSON.parse(kept) as Look)
} catch {
  // Without storage the choice arrives with the settings.
}

/** Both pages call this once. */
export function useLook() {
  const settings = useView("settings")
  useEffect(() => {
    if (!settings) return
    const look: Look = { theme: settings.theme, stillness: settings.stillness, largerText: settings.largerText }
    apply(look)
    try {
      localStorage.setItem(KEPT, JSON.stringify(look))
    } catch {
      // As above.
    }
  }, [settings])
  return settings
}

const systemDark = () => matchMedia("(prefers-color-scheme: dark)")
const watchSystem = (changed: () => void) => {
  const query = systemDark()
  query.addEventListener("change", changed)
  return () => query.removeEventListener("change", changed)
}

export function ThemeButton() {
  const settings = useView("settings")
  const system = useSyncExternalStore(watchSystem, () => systemDark().matches)
  const choice = settings?.theme ?? "system"
  const dark = choice === "dark" || (choice === "system" && system)
  const label = `Appearance: ${NAMES[choice]}, ${dark ? "dark" : "light"} now`
  const { why, run } = useAction()
  return (
    <span className="theme">
      <Menu
      label={label}
      button={<Icon name={dark ? "moon" : "sun"} size={19} />}
      items={(["light", "dark", "system"] as const).map((theme) => ({ id: theme, label: NAMES[theme], icon: theme === "light" ? "sun" : theme === "dark" ? "moon" : "monitor", checked: theme === choice }))}
      onPick={(theme) => void run(() => send("settings", { theme: theme as Settings["theme"] }))}
    />
    <Problem why={why} />
    </span>
  )
}
