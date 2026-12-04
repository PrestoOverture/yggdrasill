import { STRINGS } from "../i18n/strings.js";
import type { PairingFailureView } from "../state/browser-auth.js";

export function SignInScreen({
  onOpenDemo,
}: {
  onOpenDemo?: () => void;
}) {
  return (
    <div className="m8-app-shell">
      <div className="m8-empty-state m8-auth-screen" data-auth-screen="signed_out">
        <h2>{STRINGS.auth.signInTitle}</h2>
        <p>{STRINGS.auth.signInBody}</p>
        {onOpenDemo && (
          <div className="m8-empty-actions">
            <button type="button" className="btn btn-subtle" onClick={onOpenDemo}>
              {STRINGS.shell.openDemoPreview}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function PairingScreen({
  failure,
}: {
  failure: PairingFailureView | null;
}) {
  if (!failure) {
    return (
      <div className="m8-app-shell">
        <div className="m8-empty-state m8-auth-screen" data-auth-screen="pairing" aria-busy="true">
          <h2>{STRINGS.auth.pairingTitle}</h2>
          <p>{STRINGS.auth.pairingBody}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="m8-app-shell">
      <div
        className="m8-empty-state m8-auth-screen"
        data-auth-screen="pair_failed"
        data-pair-failure-reason={failure.kind}
      >
        <h2>{failure.title}</h2>
        <p className="inline-error m8-auth-failure-message" role="alert">
          {failure.message}
        </p>
        <p className="m8-auth-next-action">{failure.nextAction}</p>
      </div>
    </div>
  );
}

export function CheckingSessionScreen() {
  return (
    <div className="m8-app-shell">
      <div className="m8-empty-state m8-auth-screen" data-auth-screen="checking" aria-busy="true">
        <h2>{STRINGS.auth.checkingTitle}</h2>
        <p>{STRINGS.auth.checkingBody}</p>
      </div>
    </div>
  );
}

export function ServerUnreachableScreen({
  detail,
  onRetry,
}: {
  detail?: string;
  onRetry: () => void;
}) {
  return (
    <div className="m8-app-shell">
      <div className="m8-empty-state m8-auth-screen" data-auth-screen="unreachable">
        <h2>{STRINGS.auth.unreachableTitle}</h2>
        <p>{STRINGS.auth.unreachableBody}</p>
        {detail && <p className="muted-note">{detail}</p>}
        <div className="m8-empty-actions">
          <button type="button" className="btn btn-primary" onClick={onRetry}>
            {STRINGS.shell.retry}
          </button>
        </div>
      </div>
    </div>
  );
}
