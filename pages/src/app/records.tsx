// Records: what was done (History), what is kept to do again (Recipes) and what was learned, as three parts of one page.
import { History } from "./history.tsx"
import { Learnings } from "./learnings.tsx"
import { Page } from "./page.tsx"
import { Recipes } from "./recipes.tsx"
import { Tabs } from "./tabs.tsx"

export type RecordsTab = "history" | "recipes" | "learnings"

export function Records({ tab, picked }: { tab: RecordsTab; picked: string | undefined }) {
  const tabs = (
    <Tabs
      label="Records"
      at={tab}
      tabs={[
        { id: "history", to: "/records/history", name: "History" },
        { id: "recipes", to: "/records/recipes", name: "Recipes" },
        { id: "learnings", to: "/records/learnings", name: "Learnings" },
      ]}
    />
  )
  if (tab === "history") return <History picked={picked} tabs={tabs} />
  if (tab === "recipes") return <Recipes picked={picked} tabs={tabs} />
  return (
    <Page wide title="Records">
      {tabs}
      <Learnings />
    </Page>
  )
}
