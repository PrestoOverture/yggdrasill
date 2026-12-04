import {
  getConnectionBanner,
  type ConnectionStatus,
} from "../state/reconnect.js";

export function ConnectionBanner({
  connectionStatus,
  isDemoMode = false,
}: {
  connectionStatus: ConnectionStatus;
  isDemoMode?: boolean;
}) {
  const banner = getConnectionBanner(connectionStatus, isDemoMode);
  if (!banner) return null;

  return (
    <div
      className={`m8-connection-banner is-${banner.tone}`}
      role="alert"
      aria-live="assertive"
      data-connection-banner={banner.kind}
    >
      <span className="m8-connection-banner-dot" aria-hidden="true" />
      <span className="m8-connection-banner-text">{banner.text}</span>
    </div>
  );
}
