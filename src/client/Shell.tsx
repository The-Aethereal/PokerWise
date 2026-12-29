import { Component, useEffect, useRef, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { HelpIcon, LedgerIcon, PlayIcon, YouIcon } from "./art/icons";
import { translate, useText } from "./i18n";
import { LedgerAlarm } from "./ledger/CheckPage";
import { useWaiting } from "./ledger/store";

const TABS = [
  { href: "/", text: "nav.play", Icon: PlayIcon },
  { href: "/ledger", text: "nav.ledger", Icon: LedgerIcon },
  { href: "/you", text: "nav.you", Icon: YouIcon },
] as const;

export const BRAND = "PokerWise"; // a name, so it is the same in every language

const isIn = (path: string, tab: string) => path === tab || (tab !== "/" && path.startsWith(`${tab}/`));

export function Wordmark() {
  return <span className="wordmark">{BRAND}</span>;
}

/** A page that breaks must not take the warnings and the menu down with it. */
export class Boundary extends Component<{ children: ReactNode }, { broken: boolean }> {
  override state = { broken: false };
  static getDerivedStateFromError = () => ({ broken: true });
  override render() {
    if (!this.state.broken) return this.props.children;
    return (
      <>
        <h1>{translate("error.brokenTitle")}</h1>
        <p>{translate("error.brokenBody")}</p>
        <button className="button" type="button" onClick={() => location.reload()}>
          {translate("error.reload")}
        </button>
      </>
    );
  }
}

export function Shell({ children }: { children: ReactNode }) {
  const t = useText();
  const [path] = useLocation();
  const main = useRef<HTMLElement>(null);
  const firstPath = useRef(path);
  const { approvals, objections } = useWaiting();
  const waiting = approvals.length + objections.length > 0;

  useEffect(() => {
    const tab = TABS.find((x) => isIn(path, x.href));
    document.title = tab ? `${translate(tab.text)} · ${BRAND}` : BRAND;
    if (path === firstPath.current) return;
    firstPath.current = "";
    main.current?.focus({ preventScroll: true }); // screen readers start at the new page
    window.scrollTo(0, 0);
  }, [path]);

  return (
    <div className="shell">
      <a className="skip" href="#main">
        {t("nav.skip")}
      </a>
      <header>
        <Wordmark />
        <Link className="icon-button header-help" href="/help" aria-label={t("help.title")}>
          <HelpIcon />
        </Link>
        <nav aria-label={t("nav.label")}>
          {TABS.map(({ href, text, Icon }) => (
            <Link key={href} href={href} aria-current={isIn(path, href) ? "page" : undefined}>
              <Icon />
              {t(text)}
              {href === "/" && waiting && <span className="nav-dot" role="img" aria-label={t("nav.waiting")} />}
            </Link>
          ))}
        </nav>
      </header>
      <main id="main" ref={main} tabIndex={-1}>
        <LedgerAlarm />
        <Boundary key={path}>{children}</Boundary>
      </main>
    </div>
  );
}
