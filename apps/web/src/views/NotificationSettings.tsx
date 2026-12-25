import { useEffect, useState } from "react";
import { STRINGS } from "../i18n/strings.js";
import {
  browserNotificationEnv,
  notificationSetting,
  setNotifications,
  type NotificationEnv,
  type NotificationSetting,
} from "../state/notifications.js";

/** The switch for this browser. Nothing else asks for the browser's permission. */
export function NotificationSettings({ env }: { env?: NotificationEnv }) {
  const [resolvedEnv] = useState(() => env ?? browserNotificationEnv());
  const [setting, setSetting] = useState<NotificationSetting>(() => notificationSetting(resolvedEnv));
  const [asking, setAsking] = useState(false);

  // The person may change the permission in the browser while Settings is open.
  useEffect(() => {
    const refresh = () => setSetting(notificationSetting(resolvedEnv));
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [resolvedEnv]);

  async function toggle(on: boolean) {
    setAsking(true);
    try {
      setSetting(await setNotifications(resolvedEnv, on));
    } finally {
      setAsking(false);
    }
  }

  const strings = STRINGS.notifications;
  const note = setting === "denied" ? strings.denied
    : setting === "unanswered" ? strings.unanswered
      : setting === "unsupported" ? strings.unsupported
        : null;
  return (
    <div className="m8-notification-setting" data-notification-setting={setting}>
      <label className="m8-notification-label">
        <input
          type="checkbox"
          checked={setting === "on"}
          disabled={asking || setting === "unsupported"}
          onChange={event => void toggle(event.target.checked)}
        />
        <span>{strings.label}</span>
      </label>
      <p className="muted-note">{strings.hint}</p>
      {note && <p className="form-error" role="alert">{note}</p>}
    </div>
  );
}
