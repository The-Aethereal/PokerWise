import { type ReactNode, Suspense, lazy, useCallback, useEffect, useState } from "react";
import { Link, Route, Switch, useLocation } from "wouter";
import { navigate } from "wouter/use-browser-location";
import type { Me } from "../shared/api";
import { loadMe } from "./api";
import { applyBack } from "./art/Cards";
import { setLanguage, useText } from "./i18n";
import { Intro, introSeen } from "./learn/Intro";
import { CheckPage } from "./ledger/CheckPage";
import { DebtPage, PlayerPage } from "./ledger/People";
import { LedgerProvider } from "./ledger/store";
import { Join } from "./pages/Join";
import { Ledger } from "./pages/Ledger";
import { NewGame } from "./pages/NewGame";
import { OpenTable } from "./pages/OpenTable";
import { Play } from "./pages/Play";
import { Record } from "./pages/Record";
import { Setup } from "./pages/Setup";
import { Welcome } from "./pages/Welcome";
import { You } from "./pages/You";
import { Boundary, Shell, Wordmark } from "./Shell";
import { applyTheme } from "./theme";

// Pages most visits never open come in their own files. The table is one of them, but it is fetched
// ahead of time (see SignedIn), so opening it never waits.
const loadGame = () => import("./pages/Game");
const Game = lazy(() => loadGame().then((m) => ({ default: m.Game })));
const FairPage = lazy(() => import("./learn/FairPage").then((m) => ({ default: m.FairPage })));
const HelpPage = lazy(() => import("./learn/Help").then((m) => ({ default: m.HelpPage })));
const Practice = lazy(() => import("./learn/Practice").then((m) => ({ default: m.Practice })));
const ReplayPage = lazy(() => import("./learn/ReplayPage").then((m) => ({ default: m.ReplayPage })));
const AdminPage = lazy(() => import("./ledger/AdminPage").then((m) => ({ default: m.AdminPage })));
const GamePage = lazy(() => import("./ledger/GamePage").then((m) => ({ default: m.GamePage })));
const HistoryPage = lazy(() => import("./ledger/HistoryPage").then((m) => ({ default: m.HistoryPage })));
const Privacy = lazy(() => import("./pages/Privacy").then((m) => ({ default: m.Privacy })));
const Screen = lazy(() => import("./pages/Screen").then((m) => ({ default: m.Screen })));
const LinkScreen = lazy(() => import("./pages/Screen").then((m) => ({ default: m.LinkScreen })));

/** Waits for a page's file. If it cannot be fetched, the nearest Boundary says so and offers a reload. */
function Arriving({ children }: { children: ReactNode }) {
  const t = useText();
  return <Suspense fallback={<div className="centred" role="status" aria-label={t("loading")} />}>{children}</Suspense>;
}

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
        await setLanguage(user.language).catch(() => {}); // English is better than no table
        const back = takeReturnPath();
        if (back) navigate(back, { replace: true });
      }
      setState({ status: "ready", me: user });
    } catch {
      setState({ status: "offline" });
    }
  }, []);
  useEffect(() => void load(), [load]);

  // These need no account and no answer from the server.
  if (path === "/screen" || path === "/fair" || path === "/privacy") {
    return (
      <Boundary key={path}>
        <Arriving>{path === "/screen" ? <Screen /> : path === "/fair" ? <FairPage /> : <Privacy />}</Arriving>
      </Boundary>
    );
  }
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
  useEffect(() => void loadGame().catch(() => {}), []);
  if (intro && path === "/") return <Intro onDone={() => setIntro(false)} />;
  if (path === "/practice") {
    return (
      <Boundary key="practice">
        <Arriving>
          <Practice />
        </Arriving>
      </Boundary>
    );
  }
  const table = /^\/game\/([\w-]+)$/.exec(path)?.[1];
  if (table) {
    return (
      <Boundary key={table}>
        <Arriving>
          <Game id={table} me={me} />
        </Arriving>
      </Boundary>
    );
  }
  return (
    <Shell>
      <Arriving>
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
      </Arriving>
    </Shell>
  );
}
