import { useEffect, useReducer, useState } from "react";
import { connectSocket, type ConnectionStatus } from "./api/socket.js";
import { initialWorkspace, reduceWorkspace } from "./state/workspace.js";

export function App({ token }: { token: string | null }) {
  const [workspace, dispatch] = useReducer(reduceWorkspace, initialWorkspace);
  const [status, setStatus] = useState<ConnectionStatus>("Connecting");

  useEffect(() => {
    if (token) return connectSocket(token, dispatch, setStatus);
  }, [token]);

  return (
    <main>
      <h1>Yggdrasill</h1>
      <p role="status">{token ? status : "Open the launch URL printed by the server."}</p>
      <h2>Projects</h2>
      {workspace.projects.length > 0 ? (
        <ul>
          {workspace.projects.map(project => (
            <li key={project.id}>
              <strong>{project.name}</strong> <span>{project.path}</span>
            </li>
          ))}
        </ul>
      ) : status === "Connected" ? <p>No projects yet.</p> : null}
    </main>
  );
}
