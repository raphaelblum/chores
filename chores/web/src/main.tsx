import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
// The typeface travels with the app: the Pi may be offline, and nothing is
// loaded from anywhere else.
import "@fontsource-variable/bricolage-grotesque/opsz.css";
// One file per area. A new screen adds its own file here, after these.
import "./styles/base.css";
import "./styles/shell.css";
import "./styles/sheet.css";
import "./styles/tasks.css";
import "./styles/due.css";
import "./styles/all.css";
import "./styles/history.css";
import "./styles/task-sheet.css";
import "./styles/editor.css";
import "./styles/settings.css";
import "./styles/entry.css";

createRoot(document.getElementById("root")!).render(<App />);
