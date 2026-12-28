import { useCallback, useEffect, useState } from "react";
import { Link, Route, Switch, useLocation } from "wouter";
import type { Me } from "../shared/api";
import { loadMe } from "./api";
import { setLanguage, useText } from "./i18n";
import { Game } from "./pages/Game";
import { Ledger } from "./pages/Ledger";
import { NewGame } from "./pages/NewGame";
import { Play } from "./pages/Play";
import { Privacy } from "./pages/Privacy";
import { Setup } from "./pages/Setup";
import { Welcome } from "./pages/Welcome";
import { You } from "./pages/You";
import { Shell, Wordmark } from "./Shell";
import { applyTheme } from "./theme";

type State = { status: "loading" } | { status: "offline" } | { status: "ready"; me: Me | null };

export function App() {
  const t = useText();
  const [path] = useLocation();
  const [state, setState] = useState<State>({ status: "loading" });

  const load = useCallback(async () => {
    setState({ status: "loading" });
    try {
      const { user } = await loadMe();
      if (user) {
        applyTheme(user.theme);
        await setLanguage(user.language);
      }
      setState({ status: "ready", me: user });
    } catch {
      setState({ status: "offline" });
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (path === "/privacy") return <Privacy />; // needs no account and no connection to the server
  if (state.status === "loading") {
    return (
      <div className="centred" role="status" aria-label={t("loading")}>
        <Wordmark />
      </div>
    );
  }
  if (state.status === "offline") {
    return (
      <main className="centred">
        <h1>{t("error.loadTitle")}</h1>
        <p>{t("error.loadBody")}</p>
        <button className="button" type="button" onClick={load}>
          {t("error.retry")}
        </button>
      </main>
    );
  }
  const { me } = state;
  if (!me) return <Welcome />;
  const table = /^\/game\/([\w-]+)$/.exec(path)?.[1];
  if (table) return <Game key={table} id={table} me={me} />;
  return (
    <Shell>
      <Switch>
        <Route path="/">
          <Play me={me} />
        </Route>
        <Route path="/new">
          <NewGame />
        </Route>
        <Route path="/new/setup">
          <Setup me={me} />
        </Route>
        <Route path="/ledger">
          <Ledger />
        </Route>
        <Route path="/you">
          <You me={me} onChange={(next) => setState({ status: "ready", me: next })} />
        </Route>
        <Route>
          <h1>{t("error.notFoundTitle")}</h1>
          <p>{t("error.notFoundBody")}</p>
          <Link className="button" href="/">
            {t("error.goHome")}
          </Link>
        </Route>
      </Switch>
    </Shell>
  );
}
