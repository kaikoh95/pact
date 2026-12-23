import { createRoot } from "react-dom/client"
import "../look/look.css"
import "./app.css"
import { App } from "./app.tsx"

createRoot(document.getElementById("root")!).render(<App />)
