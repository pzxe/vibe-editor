// Vibe Editor's interface: connects by itself, then the chat and the tools.
import { useEffect, useState } from "react";
import { connectWithKey, keyFromAddress, loadToken, saveToken, useBridge } from "./bridge.ts";
import { Chat } from "./Chat.tsx";
import { useI18n } from "./i18n/react.tsx";

export function App() {
  const { t } = useI18n();
  const [key] = useState<string | null>(keyFromAddress);
  const [connecting, setConnecting] = useState(key !== null);
  const [token, setToken] = useState<string | null>(() => (key === null ? loadToken() : null));
  const connection = useBridge(token);

  useEffect(() => {
    if (key === null) return;
    void connectWithKey(key).then((fresh) => {
      if (fresh) saveToken(fresh);
      setToken(fresh ?? loadToken());
      setConnecting(false);
    });
  }, [key]);

  if (connecting) return null;
  if (token && connection.status !== "rejected") return <Chat connection={connection} token={token} />;
  return (
    <div className="start">
      <div className="start-card">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          Vibe Editor
        </div>
        <h1>{t("start.title")}</h1>
        <p className="muted">{t("start.help")}</p>
      </div>
    </div>
  );
}
