import type { AgentQuotaError } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";

export function AgentQuotaHint({ model, hint }: AgentQuotaError) {
  return (
    <div className="m8-quota-hint">
      <div>
        {STRINGS.coordinator.quotaModelLabel} <strong>{model}</strong>
      </div>
      <div>{hint}</div>
    </div>
  );
}
