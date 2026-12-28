import { Chip } from "../art/Chip";
import { useText } from "../i18n";

export function Ledger() {
  const t = useText();
  return (
    <>
      <h1>{t("ledger.title")}</h1>
      <section className="empty">
        <svg className="empty-art" viewBox="0 0 120 64" aria-hidden="true">
          <Chip x={34} y={34} r={24} tone="text" />
          <Chip x={82} y={34} r={24} />
        </svg>
        <h2>{t("ledger.heading")}</h2>
        <p>{t("ledger.body")}</p>
      </section>
    </>
  );
}
