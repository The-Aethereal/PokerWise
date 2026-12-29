import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import type { Me } from "../../shared/api";
import { MAX_PLAYERS } from "../../engine/engine";
import { PLACE_MAX } from "../../shared/config";
import type { Member } from "../../shared/games";
import { ApiError, loadMembers, startGame } from "../api";
import { CloseIcon, DownIcon, UpIcon } from "../art/icons";
import { Names } from "../art/Names";
import { problemText } from "../game/problems";
import { useText, type TextKey } from "../i18n";
import { NumberField } from "../NumberField";

export function Setup({ me }: { me: Me }) {
  const t = useText();
  const [, go] = useLocation();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [dealer, setDealer] = useState("");
  const [search, setSearch] = useState("");
  const [buyIn, setBuyIn] = useState("500");
  const [small, setSmall] = useState("10");
  const [big, setBig] = useState("20");
  const [ante, setAnte] = useState("0");
  const [place, setPlace] = useState("");
  const [problem, setProblem] = useState<TextKey | null>(null);
  const [starting, setStarting] = useState(false);

  async function load() {
    setFailed(false);
    try {
      const list = await loadMembers();
      setMembers(list);
      const free = new Set(list.filter((m) => !m.playing).map((m) => m.id));
      setChosen((now) => (now.length ? now.filter((id) => free.has(id)) : free.has(me.id) ? [me.id] : []));
    } catch {
      setFailed(true);
    }
  }
  useEffect(() => void load(), []);

  if (failed) {
    return (
      <>
        <h1>{t("error.loadTitle")}</h1>
        <p>{t("error.loadBody")}</p>
        <button className="button" type="button" onClick={load}>
          {t("error.retry")}
        </button>
      </>
    );
  }
  if (!members) return <p role="status">{t("loading")}</p>;

  const byId = new Map(members.map((m) => [m.id, m]));
  const seated = chosen.map((id) => byId.get(id)!);
  const firstDealer = chosen.includes(dealer) ? dealer : chosen[0];
  const words = search.trim().toLocaleLowerCase();
  const others = members.filter((m) => !chosen.includes(m.id) && `${m.realName} ${m.nickname ?? ""}`.toLocaleLowerCase().includes(words));

  const move = (i: number, by: number) => {
    const next = [...chosen];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    setChosen(next);
  };

  async function start() {
    const amounts = [buyIn, small, big, ante].map(Number) as [number, number, number, number];
    if (chosen.length < 2) return setProblem("problem.need_two_players");
    if (amounts[1] < 1 || amounts[1] > amounts[2]) return setProblem("setup.badBlinds");
    if (amounts[2] > amounts[0]) return setProblem("setup.badBuyIn");
    if (amounts[3] > amounts[2]) return setProblem("setup.badAnte");
    setProblem(null);
    setStarting(true);
    try {
      const game = await startGame({ players: chosen, firstDealer: firstDealer!, buyIn: amounts[0], blinds: { smallBlind: amounts[1], bigBlind: amounts[2], ante: amounts[3] }, place });
      go(`/game/${game.id}`, { replace: true });
    } catch (error) {
      setProblem(problemText(error));
      setStarting(false);
      if (error instanceof ApiError && error.code === "already_playing") void load(); // shows who is taken
    }
  }

  return (
    <>
      <h1>{t("setup.title")}</h1>
      <div className="setup">
        <div className="setup-column">
          <section aria-labelledby="order">
            <h2 id="order">{t("setup.order")}</h2>
            <p className="help">{t("setup.orderHelp")}</p>
            <ol className="order">
              {seated.map((m, i) => (
                <li key={m.id}>
                  <Names who={m} />
                  <button className="icon-button" type="button" aria-label={t("setup.moveUp", { name: m.realName })} aria-disabled={i === 0} onClick={() => i > 0 && move(i, -1)}>
                    <UpIcon />
                  </button>
                  <button className="icon-button" type="button" aria-label={t("setup.moveDown", { name: m.realName })} aria-disabled={i === chosen.length - 1} onClick={() => i < chosen.length - 1 && move(i, 1)}>
                    <DownIcon />
                  </button>
                  <button className="icon-button" type="button" aria-label={t("setup.remove", { name: m.realName })} onClick={() => setChosen(chosen.filter((id) => id !== m.id))}>
                    <CloseIcon />
                  </button>
                </li>
              ))}
            </ol>
          </section>
          <section aria-labelledby="add">
            <h2 id="add">{t("setup.add")}</h2>
            {members.length > 6 && <input type="search" className="search" aria-label={t("setup.search")} placeholder={t("setup.search")} value={search} onChange={(e) => setSearch(e.target.value)} />}
            <ul className="member-list">
              {others.map((m) => {
                const off = m.playing || chosen.length >= MAX_PLAYERS;
                return (
                  <li key={m.id}>
                    <button type="button" className="member" aria-disabled={off} onClick={() => !off && setChosen([...chosen, m.id])}>
                      <Names who={m} />
                      <span className="member-side">{t(m.playing ? "setup.busy" : "setup.addOne")}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {others.length === 0 && words !== "" && <p>{t("setup.noMatch")}</p>}
            <p className="help">{t("setup.missing", { address: location.host })}</p>
          </section>
        </div>
        <section className="setup-column" aria-labelledby="chips">
          <h2 id="chips">{t("setup.chips")}</h2>
          <div className="number-grid">
            <NumberField label={t("setup.buyIn")} value={buyIn} onChange={setBuyIn} help={t("setup.buyInHelp")} />
            <NumberField label={t("setup.ante")} value={ante} onChange={setAnte} help={t("setup.anteHelp")} />
            <NumberField label={t("setup.small")} value={small} onChange={setSmall} />
            <NumberField label={t("setup.big")} value={big} onChange={setBig} />
          </div>
          <p className="help">{t("setup.blindsHelp")}</p>
          {seated.length > 0 && (
            <>
              <label htmlFor="dealer">{t("setup.dealer")}</label>
              <select id="dealer" value={firstDealer} onChange={(e) => setDealer(e.target.value)}>
                {seated.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.realName}
                  </option>
                ))}
              </select>
            </>
          )}
          <div className="number-field">
            <label htmlFor="place">{t("setup.place")}</label>
            <input id="place" value={place} maxLength={PLACE_MAX} autoComplete="off" onChange={(e) => setPlace(e.target.value)} />
          </div>
          <p className="help">{t("setup.rebuyRule")}</p>
          <button className="button wide" type="button" aria-disabled={starting} onClick={() => !starting && start()}>
            {t(starting ? "setup.starting" : "setup.start", { count: chosen.length })}
          </button>
          <p className="status problem" role="alert">
            {problem && t(problem)}
          </p>
        </section>
      </div>
    </>
  );
}
