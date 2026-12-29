import { Link } from "wouter";
import { REPOSITORY_URL } from "../../shared/config";
import { Back, Face } from "../art/Cards";
import { useText } from "../i18n";
import { Wordmark } from "../Shell";

/** Sealed decks and the ledger chain, in pictures. */
function SealPicture({ step }: { step: 1 | 2 | 3 }) {
  return (
    <svg className="seal-picture" viewBox="0 0 240 90" aria-hidden="true">
      {step === 1 && [40, 140].map((x) => <Deck key={x} x={x} sealed />)}
      {step === 2 && (
        <>
          {[30, 90, 150, 210].map((x, i) => (
            <g key={x}>
              <rect className="device" x={x - 13} y={12} width="26" height="46" rx="5" />
              <circle className={i % 2 ? "swatch-text" : "swatch-accent"} cx={x} cy={35} r="6" />
              <path className="signal" d={`M${x} 62 Q${x} 80 120 80`} />
            </g>
          ))}
        </>
      )}
      {step === 3 && (
        <>
          <Deck x={24} sealed />
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} className="card-face" x={128 + i * 20} y={22 + (i % 2) * 6} width="17" height="25" rx="2" transform={`rotate(${i * 7 - 14} ${136 + i * 20} 40)`} />
          ))}
        </>
      )}
    </svg>
  );
}

function Deck({ x, sealed }: { x: number; sealed?: boolean }) {
  return (
    <g transform={`translate(${x} 14)`}>
      <rect className="card-shadow" x="4" y="5" width="44" height="62" rx="5" />
      <rect className="card-face" width="44" height="62" rx="5" />
      <rect className="card-back" x="4" y="4" width="36" height="54" rx="3" />
      {sealed && (
        <>
          <rect className="swatch-text" x="-4" y="25" width="52" height="12" />
          <circle className="swatch-accent" cx="22" cy="31" r="9" />
        </>
      )}
    </g>
  );
}

function ChainPicture() {
  return (
    <svg className="seal-picture" viewBox="0 0 240 90" aria-hidden="true">
      {[20, 95, 170].map((x, i) => (
        <g key={x}>
          {i > 0 && <path className="chain" d={`M${x - 29} 45h33`} />}
          <rect className="device" x={x} y={18} width="50" height="54" rx="6" />
          <path className="device-lines" d={`M${x + 9} 31h32M${x + 9} 41h24`} />
          <rect className="swatch-accent" x={x + 9} y={53} width="32" height="9" rx="4" />
        </g>
      ))}
    </svg>
  );
}

/** Readable without signing in, so anyone can look before they join. */
export function FairPage() {
  const t = useText();
  return (
    <main className="privacy fair-page">
      <Wordmark />
      <h1>{t("fairPage.title")}</h1>
      <p className="lead">{t("fairPage.intro")}</p>
      <section>
        <h2>{t("fairPage.cards")}</h2>
        <SealPicture step={1} />
        <p>{t("fairPage.seal1")}</p>
        <SealPicture step={2} />
        <p>{t("fairPage.seal2")}</p>
        <SealPicture step={3} />
        <p>{t("fairPage.seal3")}</p>
        <div className="fair-cards">
          <Face card="Ah" />
          <Back />
        </div>
        <p>{t("fairPage.seal4")}</p>
      </section>
      <section>
        <h2>{t("fairPage.ledger")}</h2>
        <ChainPicture />
        <p>{t("check.how1")}</p>
        <p>{t("check.how2")}</p>
      </section>
      <section>
        <h2>{t("fairPage.host")}</h2>
        <p>{t("fairPage.hostCan")}</p>
        <p>{t("fairPage.hostCannot")}</p>
      </section>
      <section>
        <h2>{t("fairPage.admins")}</h2>
        <p>{t("fairPage.adminsCan")}</p>
        <p>{t("fairPage.adminsCannot")}</p>
      </section>
      <section>
        <h2>{t("fairPage.limits")}</h2>
        <p>{t("fairPage.limit1")}</p>
        <p>{t("fairPage.limit2")}</p>
        <p>{t("fairPage.limit3")}</p>
      </section>
      <section>
        <h2>{t("fairPage.code")}</h2>
        <p>{t("fairPage.codeBody")}</p>
        <a className="text-link" href={REPOSITORY_URL}>
          {t("you.source")}
        </a>
        {__COMMIT__ && (
          <a className="text-link" href={`${REPOSITORY_URL}/commit/${__COMMIT__}`}>
            {t("you.version", { commit: __COMMIT__.slice(0, 7) })}
          </a>
        )}
      </section>
      <Link className="button" href="/">
        {t("privacy.back")}
      </Link>
    </main>
  );
}
