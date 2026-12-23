import { createRoot } from "react-dom/client"
import "../look/look.css"
import "./stage.css"
import { Layer } from "./layer.tsx"

createRoot(document.getElementById("root")!).render(<Layer />)
