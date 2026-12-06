import { useRef } from "react";
import { STRINGS } from "../i18n/strings.js";
import type { AcceptanceSettingsDraft } from "../state/m8-settings.js";

function syncRowKeys(keys: string[], length: number, prefix: string, nextId: { current: number }): string[] {
  while (keys.length < length) {
    keys.push(`${prefix}-${++nextId.current}`);
  }
  if (keys.length > length) {
    keys.length = length;
  }
  return keys;
}

export function AcceptanceSettingsFields({ draft, onChange, disabled }: {
  draft: AcceptanceSettingsDraft;
  onChange: (draft: AcceptanceSettingsDraft) => void;
  disabled: boolean;
}) {
  const text = STRINGS.acceptance;
  const nextKeyIdRef = useRef(0);
  const commandKeysRef = useRef<string[]>([]);
  const mountKeysRef = useRef<string[]>([]);

  const commandKeys = syncRowKeys(
    commandKeysRef.current,
    draft.setupCommands.length,
    "setup-cmd",
    nextKeyIdRef,
  );
  const mountKeys = syncRowKeys(
    mountKeysRef.current,
    draft.cacheMounts.length,
    "cache-mount",
    nextKeyIdRef,
  );

  return (
    <fieldset className="m8-acceptance-settings" disabled={disabled}>
      <legend>{text.label}</legend>
      <label className="field">
        {text.defaultImage}
        <input
          className="input"
          value={draft.image}
          onChange={event => onChange({ ...draft, image: event.target.value })}
        />
      </label>
      <label className="field">
        {text.network}
        <select
          className="input"
          value={draft.network}
          onChange={event =>
            onChange({ ...draft, network: event.target.value === "none" ? "none" : "bridge" })
          }
        >
          <option value="bridge">{text.bridge}</option>
          <option value="none">{text.none}</option>
        </select>
      </label>
      <fieldset className="m8-acceptance-list">
        <legend>{text.setupCommands}</legend>
        {draft.setupCommands.map((command, index) => (
          <div className="m8-acceptance-setting-row" key={commandKeys[index]}>
            <textarea
              className="prompt-input"
              rows={2}
              aria-label={text.setupCommand(index + 1)}
              value={command}
              onChange={event =>
                onChange({
                  ...draft,
                  setupCommands: draft.setupCommands.map((value, i) =>
                    i === index ? event.target.value : value,
                  ),
                })
              }
            />
            <button
              type="button"
              className="btn-icon"
              aria-label={text.removeCommand(index + 1)}
              onClick={() => {
                commandKeysRef.current.splice(index, 1);
                onChange({
                  ...draft,
                  setupCommands: draft.setupCommands.filter((_, i) => i !== index),
                });
              }}
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          onClick={() => {
            commandKeysRef.current.push(`setup-cmd-${++nextKeyIdRef.current}`);
            onChange({ ...draft, setupCommands: [...draft.setupCommands, ""] });
          }}
        >
          {text.addCommand}
        </button>
      </fieldset>
      <fieldset className="m8-acceptance-list">
        <legend>{text.cacheMounts}</legend>
        {draft.cacheMounts.map((mount, index) => (
          <div className="m8-acceptance-setting-row" key={mountKeys[index]}>
            <label className="field">
              {text.hostPath}
              <input
                className="input"
                aria-label={`${text.hostPath} ${index + 1}`}
                value={mount.hostPath}
                onChange={event =>
                  onChange({
                    ...draft,
                    cacheMounts: draft.cacheMounts.map((value, i) =>
                      i === index ? { ...value, hostPath: event.target.value } : value,
                    ),
                  })
                }
              />
            </label>
            <label className="field">
              {text.containerPath}
              <input
                className="input"
                aria-label={`${text.containerPath} ${index + 1}`}
                value={mount.containerPath}
                onChange={event =>
                  onChange({
                    ...draft,
                    cacheMounts: draft.cacheMounts.map((value, i) =>
                      i === index ? { ...value, containerPath: event.target.value } : value,
                    ),
                  })
                }
              />
            </label>
            <button
              type="button"
              className="btn-icon"
              aria-label={text.removeMount(index + 1)}
              onClick={() => {
                mountKeysRef.current.splice(index, 1);
                onChange({
                  ...draft,
                  cacheMounts: draft.cacheMounts.filter((_, i) => i !== index),
                });
              }}
            >
              ×
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn btn-sm btn-subtle"
          onClick={() => {
            mountKeysRef.current.push(`cache-mount-${++nextKeyIdRef.current}`);
            onChange({
              ...draft,
              cacheMounts: [...draft.cacheMounts, { hostPath: "", containerPath: "" }],
            });
          }}
        >
          {text.addMount}
        </button>
      </fieldset>
    </fieldset>
  );
}
