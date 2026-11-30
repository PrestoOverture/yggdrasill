import { createRoot } from "react-dom/client";
import "./styles.css";
import "./views/BoardGraph.css";
import { App } from "./App.js";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

const token = new URLSearchParams(window.location.search).get("token");
createRoot(root).render(<App token={token} />);
