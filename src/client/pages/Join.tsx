import { useEffect, useState, type FormEvent } from "react";
import { useLocation } from "wouter";
import { ApiError, findGame } from "../api";
import { useText, type TextKey } from "../i18n";

/** Opens the table behind a link, a scanned code or a typed one. */
export function Join({ code }: { code: string }) {
  const t = useText();
  const [, go] = useLocation();
  const [problem, setProblem] = useState<TextKey | null>(null);
  useEffect(() => {
    let current = true;
    setProblem(null);
    findGame(code).then(
      (id) => current && go(`/game/${id}`, { replace: true }),
      (error: unknown) => current && setProblem(error instanceof ApiError && error.status === 404 ? "join.unknown" : "error.offline"),
    );
    return () => {
      current = false;
    };
  }, [code, go]);
  return (
    <>
      <h1>{t("join.title")}</h1>
      {problem ? (
        <p className="status problem" role="alert">
          {t(problem)}
        </p>
      ) : (
        <p role="status">{t("loading")}</p>
      )}
      <JoinForm />
    </>
  );
}

export function JoinForm() {
  const t = useText();
  const [, go] = useLocation();
  const [code, setCode] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 6) go(`/join/${code}`);
  };
  return (
    <form className="join-form" onSubmit={submit}>
      <label htmlFor="join-code">{t("join.label")}</label>
      <div className="field-row">
        <input id="join-code" className="code-input" value={code} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))} />
        <button className="button" type="submit" aria-disabled={code.length !== 6}>
          {t("join.go")}
        </button>
      </div>
      <p className="help">{t("join.help")}</p>
    </form>
  );
}
