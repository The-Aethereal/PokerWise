import { Link } from "wouter";
import { SIGN_IN_PROBLEMS, type SignInProblem } from "../../shared/api";
import { GoogleIcon } from "../art/icons";
import { TableScene } from "../art/TableScene";
import { useText } from "../i18n";
import { Wordmark } from "../Shell";

function problemFrom(search: string): SignInProblem | null {
  const code = new URLSearchParams(search).get("signin");
  return SIGN_IN_PROBLEMS.find((p) => p === code) ?? null;
}

export function Welcome() {
  const t = useText();
  const problem = problemFrom(location.search);
  return (
    <main className="welcome">
      <div className="welcome-text">
        <Wordmark />
        {problem && (
          <div className="notice" role="alert">
            <h2>{t(`signin.${problem}.title`)}</h2>
            <p>{t(`signin.${problem}.body`)}</p>
          </div>
        )}
        <h1>{t("welcome.title")}</h1>
        <p className="lead">{t("welcome.body")}</p>
        <div className="welcome-action">
          <a className="google-button" href="/auth/google">
            <GoogleIcon />
            {t("welcome.signIn")}
          </a>
          <p className="help">{t("welcome.who")}</p>
          <Link className="text-link" href="/screen">
            {t("screen.use")}
          </Link>
          <Link className="text-link" href="/fair">
            {t("fairPage.link")}
          </Link>
          <Link className="text-link" href="/privacy">
            {t("privacy.link")}
          </Link>
        </div>
      </div>
      <TableScene />
    </main>
  );
}
