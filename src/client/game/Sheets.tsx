import { useEffect, useState } from "react";
import type { LogEntry, LogEvent, Member } from "../../shared/games";
import { apply, MAX_PLAYERS, readyPlayers } from "../../engine/engine";
import { loadLog, loadMembers } from "../api";
import { cardName } from "../art/Cards";
import { Names } from "../art/Names";
import { currentLanguage, useText, type TextKey } from "../i18n";
import { NumberField } from "../NumberField";
import { Sheet } from "../Sheet";
import { Net } from "./Results";
import type { GameControl } from "./useGame";

interface Props {
  control: GameControl;
  onClose: () => void;
}

function Problem({ control }: { control: GameControl }) {
  const t = useText();
  return (
    <p className="status problem" role="alert">
      {control.problem && t(control.problem)}
    </p>
  );
}

export function PlayersSheet({ control, onClose, onRebuy }: Props & { onRebuy: (id: string) => void }) {
  const t = useText();
  const { state, names } = control.game;
  const [sure, setSure] = useState<string | null>(null);
  return (
    <Sheet title={t("menu.players")} onClose={onClose}>
      <p className="help">{t("setup.rebuyRule")}</p>
      <ul className="player-rows">
        {state.seats.filter((s) => !s.left).map((s) => (
          <li key={s.id}>
            <Names who={names[s.id]!} />
            <span className="player-facts">
              {t("players.stack", { stack: s.stack, bought: s.boughtIn })}
              {s.waitingRebuy > 0 && <> {t("players.waiting", { amount: s.waitingRebuy })}</>}
            </span>
            <button className="button quiet" type="button" aria-label={t("players.rebuyFor", { name: names[s.id]!.realName })} aria-disabled={s.waitingRebuy > 0} onClick={() => s.waitingRebuy === 0 && onRebuy(s.id)}>
              {t("players.rebuy")}
            </button>
            <button className="button quiet" type="button" onClick={() => control.send({ type: s.sittingOut ? "sitIn" : "sitOut", player: s.id })}>
              {t(s.sittingOut ? "players.sitIn" : "players.sitOut")}
            </button>
            {state.phase === "between" && state.handNumber > 0 && (
              <button className="link-button" type="button" onClick={() => (sure === s.id ? control.send({ type: "leave", player: s.id }) : setSure(s.id))}>
                {t(sure === s.id ? "players.leaveSure" : "players.leave", { name: names[s.id]!.realName })}
              </button>
            )}
          </li>
        ))}
      </ul>
      <p className="help">{t("players.sitOutHelp")}</p>
      <Problem control={control} />
      {state.seats.length < MAX_PLAYERS && <AddPlayer control={control} />}
    </Sheet>
  );
}

function AddPlayer({ control }: { control: GameControl }) {
  const t = useText();
  const { state, names } = control.game;
  const [free, setFree] = useState<Member[] | null>(null);
  const [who, setWho] = useState("");
  const [after, setAfter] = useState(state.seats.at(-1)!.id);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadMembers().then(
      (all) => setFree(all.filter((m) => !m.playing)),
      () => setFailed(true),
    );
  }, [state.seats.length]);
  if (failed) return <p className="help">{t("error.offline")}</p>;
  if (!free) return null;
  return (
    <section className="add-player" aria-labelledby="add-player">
      <h3 id="add-player">{t("players.add")}</h3>
      {free.length === 0 ? (
        <p className="help">{t("setup.missing", { address: location.host })}</p>
      ) : (
        <>
          <label htmlFor="newcomer">{t("players.who")}</label>
          <select id="newcomer" value={who} onChange={(e) => setWho(e.target.value)}>
            <option value="">{t("players.choose")}</option>
            {free.map((m) => (
              <option key={m.id} value={m.id}>
                {m.realName}
              </option>
            ))}
          </select>
          <label htmlFor="after">{t("players.after")}</label>
          <select id="after" value={after} onChange={(e) => setAfter(e.target.value)}>
            {state.seats.map((s) => (
              <option key={s.id} value={s.id}>
                {names[s.id]!.realName}
              </option>
            ))}
          </select>
          <p className="help">{t("players.addHelp", { amount: state.buyIn })}</p>
          <button className="button" type="button" aria-disabled={!who} onClick={async () => who && (await control.send({ type: "join", player: who, after })) && setWho("")}>
            {t("players.addNow")}
          </button>
        </>
      )}
    </section>
  );
}

export function RebuySheet({ control, player, onClose }: Props & { player: string }) {
  const t = useText();
  const { state, names } = control.game;
  const [text, setText] = useState(String(state.buyIn));
  const amount = Number(text);
  const fine = amount >= 1 && amount <= state.buyIn;
  const seat = state.seats.find((s) => s.id === player)!;
  const waits = state.phase !== "between" && seat.dealtIn && !seat.folded;
  return (
    <Sheet title={t("rebuy.title", { name: names[player]!.realName })} onClose={onClose}>
      <NumberField label={t("rebuy.amount")} value={text} onChange={setText} help={t("rebuy.help", { max: state.buyIn })} />
      {waits && <p>{t("rebuy.waits")}</p>}
      <Problem control={control} />
      <button className="button wide" type="button" aria-disabled={!fine} onClick={async () => fine && (await control.send({ type: "rebuy", player, amount })) && onClose()}>
        {t("rebuy.add", { amount })}
      </button>
    </Sheet>
  );
}

export function BlindsSheet({ control, onClose }: Props) {
  const t = useText();
  const { blinds } = control.game.state;
  const [small, setSmall] = useState(String(blinds.smallBlind));
  const [big, setBig] = useState(String(blinds.bigBlind));
  const [ante, setAnte] = useState(String(blinds.ante));
  const [problem, setProblem] = useState<TextKey | null>(null);
  async function save() {
    const next = { smallBlind: Number(small), bigBlind: Number(big), ante: Number(ante) };
    if (next.smallBlind < 1 || next.smallBlind > next.bigBlind) return setProblem("setup.badBlinds");
    if (next.bigBlind > control.game.state.buyIn) return setProblem("setup.badBuyIn");
    if (next.ante > next.bigBlind) return setProblem("setup.badAnte");
    setProblem(null);
    if (await control.send({ type: "blinds", blinds: next })) onClose();
  }
  return (
    <Sheet title={t("menu.blinds")} onClose={onClose}>
      <p className="help">{t("blinds.help")}</p>
      <div className="number-grid">
        <NumberField label={t("setup.small")} value={small} onChange={setSmall} />
        <NumberField label={t("setup.big")} value={big} onChange={setBig} />
        <NumberField label={t("setup.ante")} value={ante} onChange={setAnte} />
      </div>
      <p className="status problem" role="alert">
        {problem && t(problem)}
      </p>
      <Problem control={control} />
      <button className="button wide" type="button" onClick={save}>
        {t("blinds.save")}
      </button>
    </Sheet>
  );
}

export function EndSheet({ control, onClose }: Props) {
  const t = useText();
  const { state } = control.game;
  const ready = state.phase === "between" && !control.game.seal;
  // A tournament ends in prizes. Working them out here shows exactly what will be recorded.
  const after = ready ? { ...control.game, state: apply(state, { type: "end" }).state } : control.game;
  return (
    <Sheet title={t("menu.end")} onClose={onClose}>
      {ready ? (
        <>
          <p>{t("end.check")}</p>
          {state.tournament && readyPlayers(state).length > 1 && <p className="status problem">{t("tournament.early")}</p>}
          <Net game={after} />
          <p className="help">{t("end.forGood")}</p>
          <Problem control={control} />
          <button className="button wide" type="button" onClick={() => control.send({ type: "end" })}>
            {t("end.yes")}
          </button>
        </>
      ) : (
        <p>{t("end.finishHand")}</p>
      )}
    </Sheet>
  );
}

const NOTABLE = new Set<LogEvent["type"]>(["undo", "takeover", "host", "pause", "resume", "vote", "voteStarted", "voteCancelled", "disagreed", "redeal", "noDeal", "leftOut", "playersChanged"]);

export function LogSheet({ control, onClose }: Props) {
  const t = useText();
  const { id, names, version } = control.game;
  const [entries, setEntries] = useState<LogEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    loadLog(id).then(setEntries, () => setFailed(true));
  }, [id, version]);
  const time = new Intl.DateTimeFormat(currentLanguage(), { hour: "numeric", minute: "2-digit" });
  return (
    <Sheet title={t("menu.log")} onClose={onClose}>
      <p className="help">{t("log.help")}</p>
      {failed && <p className="status problem">{t("error.offline")}</p>}
      {!entries && !failed && <p role="status">{t("loading")}</p>}
      <ol className="log">
        {entries?.map((entry) => (
          <li key={entry.seq}>
            <time dateTime={new Date(entry.at).toISOString()}>{time.format(entry.at)}</time>
            <span>
              {entry.events.map((event, i) => (
                <span key={i} className={NOTABLE.has(event.type) ? "log-line notable" : "log-line"}>
                  {describe(t, event, (player) => names[player]?.realName ?? "")}
                </span>
              ))}
            </span>
          </li>
        ))}
      </ol>
    </Sheet>
  );
}

export function describe(t: ReturnType<typeof useText>, event: LogEvent, name: (id: string) => string): string {
  switch (event.type) {
    case "undo":
      return t("log.undo", { what: describe(t, event.undone, name) });
    case "street":
      return t(`street.${event.street}`);
    case "call":
    case "bet":
    case "raise":
      return t(event.allIn ? `log.${event.type}AllIn` : `log.${event.type}`, { name: name(event.player), amount: event.amount });
    case "won":
      return t(event.chop ? "log.wonShare" : "log.won", { name: name(event.player), amount: event.amount, pot: event.pot === 0 ? t("pot.main") : t("pot.side", { number: event.pot }) });
    case "start":
      return t("log.start", { buyIn: event.buyIn, small: event.smallBlind, big: event.bigBlind, ante: event.ante });
    case "blinds":
      return t("log.blinds", { small: event.smallBlind, big: event.bigBlind, ante: event.ante });
    case "dealt":
      return t("log.dealt", { hand: event.hand, name: name(event.player) });
    case "end":
    case "order":
    case "disagreed":
    case "noDeal":
    case "playersChanged":
    case "runTwice":
    case "pause":
    case "resume":
      return t(`log.${event.type}`);
    case "offer":
    case "offerDropped":
      return t(`log.${event.type}.${event.kind}`, { amount: "amount" in event ? event.amount : 0 });
    case "bombSet":
    case "bountySet":
      return t(event.amount > 0 ? `log.${event.type}` : `log.${event.type}Off`, { amount: event.amount });
    case "bombPot":
      return t("log.bombPot", { amount: event.amount });
    case "bounty":
      return t("log.bounty", { name: name(event.player), from: name(event.from), amount: event.amount });
    case "board":
    case "board2":
    case "rabbit":
      return t(`log.${event.type}`, { cards: event.cards.map((c) => cardName(t, c)).join(", ") });
    case "show":
      return t("log.show", { name: name(event.player), cards: event.cards.map((c) => cardName(t, c)).join(", ") });
    case "voteStarted":
      return t(`log.voteStarted.${event.kind}`, { name: name(event.player) });
    case "vote":
      return t(event.passed ? "log.votePassed" : "log.voteFailed", { what: t(`log.voteStarted.${event.kind}`, { name: name(event.player) }), yes: event.yes, voters: event.voters });
    default:
      return t(`log.${event.type}`, { name: name(event.player), amount: "amount" in event ? event.amount : 0 });
  }
}
