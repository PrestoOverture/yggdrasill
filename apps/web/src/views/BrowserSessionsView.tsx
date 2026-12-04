import type { BrowserSession, PairingLinkResponse } from "@ygg/protocol";
import { STRINGS } from "../i18n/strings.js";
import {
  deriveBrowserSessionRows,
  formatSessionTimestamp,
} from "../state/browser-auth.js";

export type BrowserSessionsViewProps = {
  sessions: readonly BrowserSession[];
  currentSessionId: string | null;
  loading: boolean;
  error: string | null;
  revokingId: string | null;
  signingOut: boolean;
  creatingLink: boolean;
  createdLink: PairingLinkResponse | null;
  copiedLink: boolean;
  onRefresh: () => void;
  onRevoke: (sessionId: string) => Promise<void> | void;
  onSignOut: () => Promise<void> | void;
  onCreatePairingLink: () => Promise<void> | void;
  onCopyPairingLink: (url: string) => Promise<void> | void;
};

export function BrowserSessionsView({
  sessions,
  currentSessionId,
  loading,
  error,
  revokingId,
  signingOut,
  creatingLink,
  createdLink,
  copiedLink,
  onRefresh,
  onRevoke,
  onSignOut,
  onCreatePairingLink,
  onCopyPairingLink,
}: BrowserSessionsViewProps) {
  const rows = deriveBrowserSessionRows(sessions, currentSessionId);

  return (
    <div className="m8-browsers-manager" data-browsers-panel="true">
      <div className="m8-browsers-topbar">
        <p className="muted-note">{STRINGS.auth.browsers.description}</p>
        <div className="m8-browsers-actions">
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={creatingLink || signingOut}
            onClick={() => void onCreatePairingLink()}
          >
            {creatingLink
              ? STRINGS.auth.browsers.creatingLink
              : STRINGS.auth.browsers.createLink}
          </button>
          {currentSessionId !== null && (
            <button
              type="button"
              className="btn btn-sm btn-danger-subtle"
              disabled={signingOut || revokingId !== null}
              onClick={() => void onSignOut()}
            >
              {signingOut ? STRINGS.auth.browsers.signingOut : STRINGS.auth.browsers.signOut}
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-subtle"
            disabled={loading}
            onClick={onRefresh}
          >
            {STRINGS.auth.browsers.refresh}
          </button>
        </div>
      </div>

      {createdLink && (
        <div className="m8-pairing-link-box" data-pairing-link-box="true" role="status">
          <div className="m8-pairing-link-header">
            <strong>{STRINGS.auth.browsers.linkShownOnceNote}</strong>
            <span className="muted-note">
              {STRINGS.auth.browsers.linkExpiresPrefix}{" "}
              {formatSessionTimestamp(createdLink.expiresAt)}
            </span>
          </div>
          <div className="m8-pairing-link-row">
            <input
              type="text"
              className="input m8-pairing-link-input"
              value={createdLink.url}
              readOnly
              aria-label="One-time pairing link"
              onFocus={event => event.currentTarget.select()}
            />
            <button
              type="button"
              className="btn btn-sm btn-subtle"
              onClick={() => void onCopyPairingLink(createdLink.url)}
            >
              {copiedLink ? STRINGS.auth.browsers.copiedLink : STRINGS.auth.browsers.copyLink}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="inline-error" role="alert">
          {error}
        </div>
      )}

      {loading && rows.length === 0 ? (
        <p className="muted-note">{STRINGS.auth.browsers.loading}</p>
      ) : rows.length === 0 ? (
        <p className="muted-note">{STRINGS.auth.browsers.empty}</p>
      ) : (
        <ul className="m8-browser-session-list" data-browser-sessions-list="true">
          {rows.map(row => {
            const isRevoking = revokingId === row.session.id;
            return (
              <li
                key={row.session.id}
                className={`m8-browser-session-row ${row.isCurrent ? "is-current" : ""}`}
                data-browser-session-id={row.session.id}
                data-current-browser={row.isCurrent ? "true" : "false"}
              >
                <div className="m8-browser-session-info">
                  <div className="m8-browser-session-title">
                    <span title={row.session.userAgent ?? undefined}>{row.label}</span>
                    {row.isCurrent && (
                      <span className="meta-pill m8-this-browser-badge">
                        {STRINGS.auth.browsers.thisBrowserBadge}
                      </span>
                    )}
                  </div>
                  <div className="m8-browser-session-meta">
                    <span>
                      {STRINGS.auth.browsers.lastUsedLabel}:{" "}
                      {formatSessionTimestamp(row.session.lastUsedAt)}
                    </span>
                    <span>·</span>
                    <span>
                      {STRINGS.auth.browsers.createdLabel}:{" "}
                      {formatSessionTimestamp(row.session.createdAt)}
                    </span>
                    <span>·</span>
                    <span>
                      {STRINGS.auth.browsers.expiresLabel}:{" "}
                      {formatSessionTimestamp(row.session.expiresAt)}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-danger-subtle"
                  disabled={isRevoking || signingOut}
                  onClick={() => void onRevoke(row.session.id)}
                >
                  {isRevoking ? STRINGS.auth.browsers.revoking : STRINGS.auth.browsers.revoke}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
