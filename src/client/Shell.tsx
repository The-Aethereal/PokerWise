import { useEffect, useRef, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { LedgerIcon, PlayIcon, YouIcon } from "./art/icons";
import { translate, useText } from "./i18n";

const TABS = [
  { href: "/", text: "nav.play", Icon: PlayIcon },
  { href: "/ledger", text: "nav.ledger", Icon: LedgerIcon },
  { href: "/you", text: "nav.you", Icon: YouIcon },
] as const;

export const BRAND = "PokerWise"; // a name, so it is the same in every language

export function Wordmark() {
  return <span className="wordmark">{BRAND}</span>;
}

export function Shell({ children }: { children: ReactNode }) {
  const t = useText();
  const [path] = useLocation();
  const main = useRef<HTMLElement>(null);
  const firstPath = useRef(path);

  useEffect(() => {
    const tab = TABS.find((x) => x.href === path);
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
        <nav aria-label={t("nav.label")}>
          {TABS.map(({ href, text, Icon }) => (
            <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>
              <Icon />
              {t(text)}
            </Link>
          ))}
        </nav>
      </header>
      <main id="main" ref={main} tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
