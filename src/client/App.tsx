import { useCallback, useEffect, useState } from "react";
import { Link, Route, Switch, useLocation } from "wouter";
import { navigate } from "wouter/use-browser-location";
import type { Me } from "../shared/api";
import { loadMe } from "./api";
import { applyBack } from "./art/Cards";
import { setLanguage, useText } from "./i18n";
import { Game } from "./pages/Game";
import { FairPage } from "./learn/FairPage";
import { HelpPage } from "./learn/Help";
import { Intro, introSeen } from "./learn/Intro";
import { Practice } from "./learn/Practice";
import { ReplayPage } from "./learn/ReplayPage";
import { AdminPage } from "./ledger/AdminPage";
import { CheckPage } from "./ledger/CheckPage";
import { GamePage } from "./ledger/GamePage";
import { HistoryPage } from "./ledger/HistoryPage";
import { DebtPage, PlayerPage } from "./ledger/People";
import { LedgerProvider } from "./ledger/store";
import { Join } from "./pages/Join";
import { Ledger } from "./pages/Ledger";
import { NewGame } from "./pages/NewGame";
import { OpenTable } from "./pages/OpenTable";
import { Play } from "./pages/Play";
import { Privacy } from "./pages/Privacy";
import { Record } from "./pages/Record";
import { LinkScreen, Screen } from "./pages/Screen";
import { Setup } from "./pages/Setup";
import { Welcome } from "./pages/Welcome";
import { You } from "./pages/You";
import { Boundary, Shell, Wordmark } from "./Shell";
import { applyTheme } from "./theme";

const RETURN = "pokerwise.return";

/** Signing in goes through Google and ends on the first page. Someone who came by an invitation should still end up at the table. */
function keepReturnPath(path: string): void {
  try {
    if (/^\/(join|game|link)\/[\w-]+$/.test(path)) sessionStorage.setItem(RETURN, path);
  } catch {
    // Storage is blocked. They can open the link again.
  }
}

function takeReturnPath(): string | null {
  try {
    const path = sessionStorage.getItem(RETURN);
    sessionStorage.removeItem(RETURN);
    return path;
  } catch {
    return null;
  }
}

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
        applyBack(user.cardBack);
        await setLanguage(user.language);
        const back = takeReturnPath();
        if (back) navigate(back, { replace: true });
      }
      setState({ status: "ready", me: user });
    } catch {
      setState({ status: "offline" });
    }
  }, []);
  useEffect(() => void load(), [load]);

  if (path === "/screen") return <Screen />;
  if (path === "/fair") return <FairPage />;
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
  if (!me) {
    keepReturnPath(path);
    return <Welcome />;
  }
  return (
    <LedgerProvider key={me.id} me={me}>
      <SignedIn me={me} onChange={(next) => setState({ status: "ready", me: next })} />
    </LedgerProvider>
  );
}

function SignedIn({ me, onChange }: { me: Me; onChange: (me: Me | null) => void }) {
  const t = useText();
  const [path] = useLocation();
  const [intro, setIntro] = useState(() => !introSeen());
  if (intro && path === "/") return <Intro onDone={() => setIntro(false)} />;
  if (path === "/practice") return <Practice />;
  const table = /^\/game\/([\w-]+)$/.exec(path)?.[1];
  if (table) {
    return (
      <Boundary key={table}>
        <Game id={table} me={me} />
      </Boundary>
    );
  }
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
        <Route path="/new/table">
          <OpenTable me={me} />
        </Route>
        <Route path="/join/:code">{({ code }) => <Join code={decodeURIComponent(code)} />}</Route>
        <Route path="/link/:token">{({ token }) => <LinkScreen token={token} />}</Route>
        <Route path="/new/record">
          <Record />
        </Route>
        <Route path="/ledger">
          <Ledger tab="/ledger" />
        </Route>
        <Route path="/ledger/debts">
          <Ledger tab="/ledger/debts" />
        </Route>
        <Route path="/ledger/games">
          <Ledger tab="/ledger/games" />
        </Route>
        <Route path="/help">
          <HelpPage />
        </Route>
        <Route path="/ledger/leaders">
          <Ledger tab="/ledger/leaders" />
        </Route>
        <Route path="/ledger/replay/:seq/:game">{({ seq, game }) => <ReplayPage key={game} game={game} entry={Number(seq)} />}</Route>
        <Route path="/ledger/check">
          <CheckPage />
        </Route>
        <Route path="/ledger/history">
          <HistoryPage />
        </Route>
        <Route path="/ledger/admin">
          <AdminPage />
        </Route>
        <Route path="/ledger/game/:seq">{({ seq }) => <GamePage seq={Number(seq)} />}</Route>
        <Route path="/ledger/player/:id">{({ id }) => <PlayerPage id={decodeURIComponent(id)} />}</Route>
        <Route path="/ledger/debt/:from/:to">{({ from, to }) => <DebtPage from={decodeURIComponent(from)} to={decodeURIComponent(to)} />}</Route>
        <Route path="/you">
          <You me={me} onChange={onChange} />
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
