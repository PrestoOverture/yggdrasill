import type { ProjectCoordinator } from "@ygg/protocol";
import { getStrings, getUiLocale, type UiLocale } from "../i18n/strings.js";
import { formatLimitTime, formatQuotaHint } from "../state/m8-coordinator.js";

type Props = NonNullable<ProjectCoordinator["quotaError"]> & { locale?: UiLocale };

/** Says when the limit resets, or else since when it was reached. */
export function AgentQuotaHint({ model, hint, code, resetsAt, since, locale = getUiLocale() }: Props) {
  const { coordinator: text, agents } = getStrings(locale);
  // The server's name for a session without a chosen model.
  const shownModel = model === "agent default" ? agents.agentDefaultModel : model;
  const resets = resetsAt ? formatLimitTime(resetsAt, { reset: true, locale }) : null;
  const reached = !resets && since ? formatLimitTime(since, { locale }) : null;
  return (
    <div className="m8-quota-hint">
      <div>
        {text.quotaModelLabel} <strong>{shownModel}</strong>
      </div>
      <div>{formatQuotaHint({ hint, code }, locale)}</div>
      {resets && (
        <div>{text.quotaResetsLabel} <time dateTime={resetsAt}>{resets}</time></div>
      )}
      {reached && (
        <div>{text.quotaSinceLabel} <time dateTime={since}>{reached}</time></div>
      )}
    </div>
  );
}
