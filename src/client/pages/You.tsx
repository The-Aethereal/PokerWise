import { useRef, useState, type FormEvent } from "react";
import { Link } from "wouter";
import type { Me } from "../../shared/api";
import { AVATARS, CARD_BACKS, NICKNAME_MAX, REPOSITORY_URL, THEMES, type Theme } from "../../shared/config";
import { cleanNickname } from "../../shared/nickname";
import { saveMe, signOut } from "../api";
import { Avatar, avatarName } from "../art/Avatar";
import { applyBack, Back } from "../art/Cards";
import { LockIcon } from "../art/icons";
import { Seat } from "../art/Seat";
import { LANGUAGES, setLanguage, useText, type TextKey } from "../i18n";
import { Toggle } from "../Toggle";
import { setChoice, useChoice } from "../game/feel";
import { setHints, useHints } from "../learn/hints";
import { applyTheme } from "../theme";

interface Props {
  me: Me;
  onChange: (me: Me | null) => void;
}

export function You({ me, onChange }: Props) {
  const t = useText();
  const [draft, setDraft] = useState(me.nickname ?? "");
  const cleaned = cleanNickname(draft);
  return (
    <>
      <h1>{t("you.title")}</h1>
      <div className="you">
        <div className="you-main">
          <section className="table-panel seat-panel" aria-label={t("you.seat")}>
            <Seat player={{ realName: me.realName, nickname: cleaned.ok ? cleaned.value : me.nickname, avatar: me.avatar }} />
            {me.admin && <span className="tag">{t("you.admin")}</span>}
          </section>
          <Nickname me={me} draft={draft} setDraft={setDraft} onChange={onChange} />
          <dl className="facts">
            <dt>
              {t("you.realName")} <LockIcon />
            </dt>
            <dd>{me.realName}</dd>
            <dd className="help">{t("you.realNameHelp")}</dd>
            <dt>
              {t("you.email")} <LockIcon />
            </dt>
            <dd>{me.email}</dd>
            <dd className="help">{t("you.emailHelp")}</dd>
            <dt>{t("you.playerId")}</dt>
            <dd>
              <code>{me.id}</code>
            </dd>
            <dd className="help">{t("you.playerIdHelp")}</dd>
          </dl>
        </div>
        <div className="you-side">
          <Appearance me={me} onChange={onChange} />
          <Playing me={me} onChange={onChange} />
          <About onSignedOut={() => onChange(null)} />
        </div>
      </div>
    </>
  );
}

function Nickname({ me, draft, setDraft, onChange }: Props & { draft: string; setDraft: (text: string) => void }) {
  const t = useText();
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [problem, setProblem] = useState<TextKey | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (state === "saving") return;
    const cleaned = cleanNickname(draft);
    if (!cleaned.ok) {
      setProblem(cleaned.problem === "too_long" ? "you.nicknameTooLong" : "you.nicknameBadCharacters");
      return;
    }
    setProblem(null);
    setState("saving");
    try {
      const { user } = await saveMe({ nickname: draft });
      setDraft(user?.nickname ?? "");
      onChange(user);
      setState("saved");
    } catch {
      setProblem("error.saveFailed");
      setState("idle");
    }
  }

  return (
    <form className="nickname" onSubmit={submit} noValidate>
      <label htmlFor="nickname">{t("you.nickname")}</label>
      <div className="field-row">
        <input
          id="nickname"
          value={draft}
          autoComplete="off"
          aria-describedby="nickname-help nickname-status"
          aria-invalid={problem !== null}
          onChange={(e) => {
            setDraft(e.target.value);
            setProblem(null);
            setState("idle");
          }}
        />
        <button className="button" type="submit" aria-disabled={state === "saving" || cleanedEquals(draft, me.nickname)}>
          {state === "saving" ? t("you.saving") : t("you.save")}
        </button>
      </div>
      <p className="help" id="nickname-help">
        {t("you.nicknameHelp", { max: NICKNAME_MAX })}
      </p>
      <p className={problem ? "status problem" : "status"} id="nickname-status" role="status">
        {problem ? t(problem, { max: NICKNAME_MAX }) : state === "saved" ? t("you.saved") : null}
      </p>
    </form>
  );
}

function cleanedEquals(draft: string, saved: string | null): boolean {
  const cleaned = cleanNickname(draft);
  return cleaned.ok && cleaned.value === saved;
}

function Appearance({ me, onChange }: Props) {
  const t = useText();
  const [failed, setFailed] = useState(false);
  // Quick changes add up, and are saved one after another, so the last choice is the one that stays.
  const wanted = useRef(me);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  async function save(changes: { theme: Theme } | { language: string } | { avatar: number } | { cardBack: number }) {
    setFailed(false);
    wanted.current = { ...me, ...wanted.current, nickname: me.nickname, shareStyle: me.shareStyle, ...changes };
    const next = wanted.current;
    const show = async (who: Me) => {
      applyTheme(who.theme);
      applyBack(who.cardBack);
      await setLanguage(who.language);
      if (who === wanted.current) onChange(who);
    };
    const keep = (what: Parameters<typeof saveMe>[0]) => {
      const done = saving.current.then(() => saveMe(what));
      saving.current = done.catch(() => {});
      return done;
    };
    try {
      await Promise.all([show(next), keep(changes)]); // seen at once, and saved in the order of the taps
    } catch {
      setFailed(true);
      if (next !== wanted.current) return; // a later choice has taken over
      wanted.current = me;
      const before = Object.fromEntries(Object.keys(changes).map((key) => [key, me[key as keyof Me]]));
      await Promise.allSettled([show(me), keep(before)]);
    }
  }

  return (
    <section className="appearance">
      <fieldset>
        <legend>{t("you.theme")}</legend>
        <div className="themes">
          {THEMES.map((theme) => (
            <label key={theme} className="theme" data-theme={theme}>
              <input type="radio" name="theme" checked={me.theme === theme} onChange={() => save({ theme })} />
              <svg viewBox="0 0 84 48" aria-hidden="true">
                <rect className="rail" x="4" y="5" width="76" height="38" rx="19" />
                <rect className="felt" x="8" y="9" width="68" height="30" rx="15" />
                <circle className="swatch-accent" cx="33" cy="24" r="7" />
                <circle className="swatch-text" cx="51" cy="24" r="7" />
              </svg>
              <span>{t(`theme.${theme}`)}</span>
            </label>
          ))}
        </div>
        <p className="help">{t("you.themeHelp")}</p>
      </fieldset>
      <fieldset>
        <legend>{t("you.avatar")}</legend>
        <div className="pictures">
          {Array.from({ length: AVATARS }, (_, i) => (
            <label key={i} className="picture">
              <input type="radio" name="avatar" checked={me.avatar === i} onChange={() => save({ avatar: i })} aria-label={avatarName(t, i)} />
              {i === 0 ? <span className="seat-chip">{(me.nickname ?? me.realName)[0]?.toLocaleUpperCase()}</span> : <Avatar number={i} />}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>{t("you.cardBack")}</legend>
        <div className="pictures backs">
          {Array.from({ length: CARD_BACKS }, (_, i) => (
            <label key={i} className="picture">
              <input type="radio" name="back" checked={me.cardBack === i} onChange={() => save({ cardBack: i })} aria-label={t("you.cardBackNumber", { number: i + 1 })} />
              <Back design={i} />
            </label>
          ))}
        </div>
        <p className="help">{t("you.cardBackHelp")}</p>
      </fieldset>
      <label htmlFor="language">{t("you.language")}</label>
      <select id="language" value={me.language} onChange={(e) => save({ language: e.target.value })}>
        {LANGUAGES.map(({ code, name }) => (
          <option key={code} value={code} lang={code}>
            {name}
          </option>
        ))}
      </select>
      <p className="help">{t("you.languageHelp")}</p>
      <p className="status problem" role="status">
        {failed ? t("error.saveFailed") : null}
      </p>
    </section>
  );
}

function Playing({ me, onChange }: Props) {
  const t = useText();
  const hints = useHints();
  const sounds = useChoice("sounds");
  const throws = useChoice("throws");
  const [failed, setFailed] = useState(false);
  async function share(shareStyle: boolean) {
    setFailed(false);
    onChange({ ...me, shareStyle });
    try {
      await saveMe({ shareStyle });
    } catch {
      onChange(me);
      setFailed(true);
    }
  }
  return (
    <section className="playing">
      <h2>{t("you.playing")}</h2>
      <Toggle on={hints} onChange={setHints} text={t("you.hints")} help={t("you.hintsHelp")} />
      <Toggle on={sounds} onChange={(on) => setChoice("sounds", on)} text={t("you.sounds")} help={t("you.soundsHelp")} />
      <Toggle on={throws} onChange={(on) => setChoice("throws", on)} text={t("you.throws")} help={t("you.throwsHelp")} />
      <Toggle on={me.shareStyle} onChange={share} text={t("you.shareStyle")} help={t("you.shareStyleHelp")} />
      <Link className="text-link" href={`/ledger/player/${encodeURIComponent(me.id)}`}>
        {t("you.stats")}
      </Link>
      <p className="status problem" role="status">
        {failed ? t("error.saveFailed") : null}
      </p>
    </section>
  );
}

function About({ onSignedOut }: { onSignedOut: () => void }) {
  const t = useText();
  const [failed, setFailed] = useState(false);

  async function leave() {
    setFailed(false);
    try {
      await signOut();
      onSignedOut();
    } catch {
      setFailed(true);
    }
  }

  return (
    <section className="about">
      <h2>{t("you.about")}</h2>
      <p>
        <a href={REPOSITORY_URL}>{t("you.source")}</a>
      </p>
      <Link className="text-link" href="/fair">
        {t("fairPage.link")}
      </Link>
      <Link className="text-link" href="/privacy">
        {t("privacy.link")}
      </Link>
      {__COMMIT__ && (
        <p className="help">
          <a href={`${REPOSITORY_URL}/commit/${__COMMIT__}`}>{t("you.version", { commit: __COMMIT__.slice(0, 7) })}</a>
        </p>
      )}
      <button className="button quiet" type="button" onClick={leave}>
        {t("you.signOut")}
      </button>
      <p className="status problem" role="status">
        {failed ? t("error.signOutFailed") : null}
      </p>
    </section>
  );
}
