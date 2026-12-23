import { createRoot } from "react-dom/client"
import "../look/look.css"
import "./app.css"
import { ready } from "../look/logo.tsx"
import { App } from "./app.tsx"

void ready().then(() => createRoot(document.getElementById("root")!).render(<App />))
