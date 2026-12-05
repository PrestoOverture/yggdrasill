import type { AgentQuotaError } from "@ygg/protocol";

export function AgentQuotaHint({ model, hint }: AgentQuotaError) {
  return (
    <div>
      <div>Model: <strong>{model}</strong></div>
      <div>{hint}</div>
    </div>
  );
}
