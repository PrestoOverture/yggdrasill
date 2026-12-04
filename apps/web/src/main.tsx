import { createRoot } from "react-dom/client";
import "./styles.css";
import "./views/BoardGraph.css";
import "./views/M8Shell.css";
import { parseDemoConfig } from "./api/m8-stub.js";
import { App } from "./App.js";
import { consumePairingHash, isPairRoute } from "./state/browser-auth.js";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

const params = new URLSearchParams(window.location.search);
const token = params.get("token");
const demoConfig = parseDemoConfig(window.location.search);
const initialPairMode = isPairRoute(window.location.pathname);
const initialPairingCredential = initialPairMode
  ? consumePairingHash(window.location, window.history)
  : null;

createRoot(root).render(
  <App
    token={token}
    demoConfig={demoConfig}
    initialPairMode={initialPairMode}
    initialPairingCredential={initialPairingCredential}
  />,
);
