import { Link } from "wouter";
import type { Me } from "../../shared/api";
import { Seat } from "../art/Seat";
import { useText } from "../i18n";

export function Play({ me }: { me: Me }) {
  const t = useText();
  return (
    <>
      <h1>{t("play.title", { name: me.nickname ?? me.realName })}</h1>
      <section className="table-panel">
        <h2>{t("play.heading")}</h2>
        <p>{t("play.body")}</p>
        <Link className="button" href="/you">
          {t("play.action")}
        </Link>
        <Seat player={me} />
      </section>
    </>
  );
}
