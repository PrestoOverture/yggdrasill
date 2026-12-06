import type { AgentQuotaError } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import { formatQuotaHint } from "../state/m8-coordinator.js";

export function AgentQuotaHint({ model, hint, code }: AgentQuotaError) {
  return (
    <div className="m8-quota-hint">
      <div>
        {STRINGS.coordinator.quotaModelLabel} <strong>{model}</strong>
      </div>
      <div>{formatQuotaHint({ hint, code })}</div>
    </div>
  );
}
