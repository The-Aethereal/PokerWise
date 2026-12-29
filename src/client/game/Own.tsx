import { useEffect, useState } from "react";
import { contenders, MAX_PLAYERS, nextDealer, readyPlayers } from "../../engine/engine";
import { WAIT } from "../../shared/config";
import { dealsCards } from "../../shared/config";
import { DownIcon, UpIcon } from "../art/icons";
import { Names } from "../art/Names";
import { useText } from "../i18n";
import { Sheet } from "../Sheet";
import { WonList } from "./Between";
import { Betting, DEAL, streetIsNew } from "./Betting";
import { handName, MyCards } from "./Dealt";
import type { FairPlay } from "./fairPlay";
import { BetweenExtras, ClockLine, OfferBox, RunTwice } from "./Extras";
import { play as playSound } from "./feel";
import { Invite } from "./Invite";
import { openPot, PickWinner, ShowdownLine } from "./Showdown";
import { useTableClock, type GameControl } from "./useGame";

/** The bottom panel when everyone plays from their own phone. */
export function OwnPanel({ control, me, play, onRebuy }: { control: GameControl; me: string; play: FairPlay; onRebuy: () => void }) {
  const t = useText();
  const { game } = control;
  const { state, names, paused } = game;
  const seat = state.seats.find((s) => s.id === me && !s.left);
  const host = game.operatorId === me;
  const dealt = dealsCards(game.mode);
  return (
    <>
      {game.mode === "online" && play.mine && game.cards && seat && <MyCards game={game} mine={play.mine} folded={seat.folded} />}
      {game.vote && <VoteBox control={control} me={me} />}
      {game.offer && <OfferBox control={control} me={me} />}
      <ClockLine control={control} />
      {seat?.away && (
        <Notice text={t("away.you")}>
          <button className="button" type="button" onClick={() => control.send({ type: "back", player: me })}>
            {t("away.back")}
          </button>
        </Notice>
      )}
      {paused ? (
        <Notice text={t("pause.on", { name: names[game.operatorId]!.realName })}>
          {host && (
            <button className="button" type="button" onClick={() => control.send({ type: "pause", on: false })}>
              {t("pause.resume")}
            </button>
          )}
        </Notice>
      ) : game.seal ? (
        <p className="instruction" role="status">
          {t("seal.shuffling")}
        </p>
      ) : state.phase === "betting" ? (
        state.hand!.toAct === me ? (
          <Betting control={control} own />
        ) : (
          <>
            <p className="instruction">{streetIsNew(state) && !dealt ? t(DEAL[state.hand!.street]) : t(`street.${state.hand!.street}`)}</p>
            <WaitingFor control={control} me={me} players={[state.hand!.toAct!]} />
          </>
        )
      ) : state.phase === "showdown" && dealt ? (
        <p className="instruction" role="status">
          {t("dealt.runOut")}
        </p>
      ) : state.phase === "showdown" ? (
        <OwnShowdown key={game.turn} control={control} me={me} />
      ) : state.handNumber === 0 ? (
        <Lobby control={control} me={me} />
      ) : (
        <OwnBetween control={control} me={me} play={play} onRebuy={onRebuy} />
      )}
      {!seat && <Watcher control={control} me={me} />}
    </>
  );
}

function Notice({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <div className="panel-notice" role="status">
      <span>{text}</span>
      {children}
    </div>
  );
}

function VoteBox({ control, me }: { control: GameControl; me: string }) {
  const t = useText();
  const vote = control.game.vote!;
  const now = useTableClock(control);
  const mayVote = vote.voters.includes(me);
  const mine = vote.yes.includes(me) ? "yes" : vote.no.includes(me) ? "no" : null;
  return (
    <div className="vote" role="group" aria-labelledby="vote">
      <h2 id="vote">{t(`vote.${vote.kind}`, { name: control.game.names[vote.player]!.realName })}</h2>
      <p className="help">
        {t("vote.count", { yes: vote.yes.length, needed: Math.floor(vote.voters.length / 2) + 1, seconds: Math.max(0, Math.ceil((vote.endsAt - now) / 1000)) })}
      </p>
      {mayVote && (
        <div className="actions two-equal">
          <button className="button" type="button" aria-pressed={mine === "yes"} onClick={() => control.send({ type: "ballot", vote: vote.id, yes: true })}>
            {t("yes")}
          </button>
          <button className="button quiet" type="button" aria-pressed={mine === "no"} onClick={() => control.send({ type: "ballot", vote: vote.id, yes: false })}>
            {t("no")}
          </button>
        </div>
      )}
      {mine && <p className="help">{t(mine === "yes" ? "vote.saidYes" : "vote.saidNo")}</p>}
    </div>
  );
}

/** Says who everyone is waiting for, and what can be done if they do not answer. */
function WaitingFor({ control, me, players }: { control: GameControl; me: string; players: string[] }) {
  const t = useText();
  const { game } = control;
  const { state, names, gone, turnSince, vote } = game;
  const now = useTableClock(control);
  const seated = state.seats.some((s) => s.id === me && !s.left);
  const headsUp = state.seats.filter((s) => s.dealtIn && !s.folded).length === 2;
  return (
    <>
      {players.map((id) => {
        const name = names[id]!.realName;
        const lost = gone[id];
        const voteAt = lost === undefined ? turnSince + WAIT.idle : Math.max(lost, turnSince) + (headsUp ? WAIT.goneHeadsUp : WAIT.gone);
        const seconds = Math.ceil((voteAt - now) / 1000);
        return (
          <div key={id} className="waiting">
            <div className="turn-line" role="status">
              <Names who={names[id]!} />
              <span className="turn-word">{t(state.phase === "betting" ? "game.toAct" : "claim.toAnswer")}</span>
            </div>
            {lost !== undefined && <p className="help">{seconds > 0 ? t("wait.gone", { name, seconds }) : t("wait.goneNow", { name })}</p>}
            {seated && id !== me && !vote && (
              <div className="button-row">
                {lost === undefined && now - turnSince >= WAIT.nudge && (
                  <button className="button quiet" type="button" onClick={() => control.send({ type: "nudge", player: id })}>
                    {t("wait.nudge", { name })}
                  </button>
                )}
                {seconds <= 0 && (
                  <button className="button quiet" type="button" onClick={() => control.send({ type: "startVote", kind: "absent", player: id })}>
                    {t(state.phase === "betting" ? "wait.vote" : "wait.voteAnswer", { name })}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

function OwnShowdown({ control, me }: { control: GameControl; me: string }) {
  const t = useText();
  const { game } = control;
  const index = openPot(game);
  const inHand = contenders(game.state);
  const asked = inHand.length > 0 ? inHand : [game.operatorId];
  const [changing, setChanging] = useState(false);
  const [told, setTold] = useState(false);
  const answered = game.chosen.includes(me) && !changing;
  const others = asked.filter((id) => !game.chosen.includes(id) && id !== me);
  return (
    <>
      <ShowdownLine game={game} />
      {contenders(game.state).includes(me) && <RunTwice control={control} />}
      {asked.includes(me) && !answered && (
        <PickWinner
          game={game}
          index={index}
          own
          onPick={(winners) => {
            setChanging(false);
            void control.send({ type: "claim", pot: index, winners });
          }}
        />
      )}
      {answered && (
        <p>
          {t("claim.sent")}{" "}
          <button className="link-button" type="button" onClick={() => setChanging(true)}>
            {t("claim.change")}
          </button>
        </p>
      )}
      {(answered || !asked.includes(me)) && <WaitingFor control={control} me={me} players={others} />}
      {game.disagreed && !told && asked.includes(me) && (
        <Sheet title={t("claim.differTitle")} onClose={() => setTold(true)}>
          <p>{t("claim.differ")}</p>
          <button className="button wide" type="button" onClick={() => setTold(true)}>
            {t("claim.again")}
          </button>
        </Sheet>
      )}
    </>
  );
}

function OwnBetween({ control, me, play, onRebuy }: { control: GameControl; me: string; play: FairPlay; onRebuy: () => void }) {
  const t = useText();
  const { game } = control;
  const { state, names, operatorId } = game;
  const seat = state.seats.find((s) => s.id === me && !s.left);
  const canDeal = readyPlayers(state).length >= 2;
  const dealer = nextDealer(state);
  const dealt = dealsCards(game.mode);
  const champion = state.tournament && !canDeal ? readyPlayers(state)[0] : undefined;
  const mayStart = seat && !champion && (dealt || operatorId === me || dealer === me);
  const mayShow = dealt && seat && play.mine && !game.cards?.shown[me];
  return (
    <>
      <WonList game={game} />
      {seat && <BetweenExtras control={control} me={me} />}
      {seat?.stack === 0 && !champion && <p>{t(state.tournament && !state.tournament.rebuys ? "tournament.out" : "own.broke")}</p>}
      {mayShow && (
        <div className="show-muck">
          {/* Beside a table screen the phone lies open on the table, so it does not say what they were. */}
          <span>{game.mode === "table-screen" ? t("show.quiet") : t("show.ask", { hand: handName(t, play.mine!.map((c) => c.card), game.cards!.board.map((c) => c.card)) })}</span>
          <button className="button quiet" type="button" onClick={() => control.send({ type: "show", cards: play.mine! })}>
            {t("show.show")}
          </button>
        </div>
      )}
      <p className="instruction">{champion ? t(operatorId === me ? "tournament.wonHost" : "tournament.won", { name: names[champion]!.realName }) : !canDeal ? t("between.needTwo") : dealt ? t("between.next", { name: names[dealer!]!.realName }) : dealer === me ? t("own.youDeal") : t("between.dealer", { name: names[dealer!]!.realName })}</p>
      {mayStart ? (
        <button className="button wide" type="button" aria-disabled={!canDeal} onClick={() => canDeal && control.send({ type: "deal" })}>
          {t("between.deal", { number: state.handNumber + 1 })}
        </button>
      ) : (
        canDeal && !champion && <p className="help">{t("own.whoStarts", { dealer: names[dealer!]!.realName, host: names[operatorId]!.realName })}</p>
      )}
      {seat && (!state.tournament || (state.tournament.rebuys && seat.stack === 0 && !champion)) && (
        <div className="actions two-equal">
          <button className="button quiet" type="button" onClick={onRebuy}>
            {t("players.rebuy")}
          </button>
          {!seat.away && !state.tournament && (
            <button className="button quiet" type="button" onClick={() => control.send({ type: seat.sittingOut ? "sitIn" : "sitOut", player: me })}>
              {t(seat.sittingOut ? "players.sitIn" : "players.sitOut")}
            </button>
          )}
        </div>
      )}
    </>
  );
}

/** Before the first hand: people arrive, and the host puts them in seat order. */
function Lobby({ control, me }: { control: GameControl; me: string }) {
  const t = useText();
  const { game } = control;
  const { state, names, operatorId, gone } = game;
  const host = operatorId === me;
  const seated = state.seats.some((s) => s.id === me);
  const ids = state.seats.map((s) => s.id);
  const order = (players: string[], firstDealer = state.button) => void control.send({ type: "order", players, firstDealer });
  const move = (i: number, by: number) => {
    const next = [...ids];
    [next[i], next[i + by]] = [next[i + by]!, next[i]!];
    order(next);
  };
  return (
    <>
      {game.code && state.seats.length < MAX_PLAYERS && <Invite code={game.code} />}
      {game.mode === "table-screen" && <p>{t("lobby.screen", { address: `${location.host}/screen` })}</p>}
      <h2>{t("lobby.here", { count: ids.length })}</h2>
      <p className="help">{t(host ? (game.mode === "online" ? "lobby.anyOrder" : "setup.orderHelp") : "lobby.order", { name: names[operatorId]!.realName })}</p>
      <ol className="order">
        {ids.map((id, i) => (
          <li key={id}>
            <Names who={names[id]!} />
            {gone[id] !== undefined && <span className="help">{t("seat.gone")}</span>}
            {host && (
              <>
                <button className="icon-button" type="button" aria-label={t("setup.moveUp", { name: names[id]!.realName })} aria-disabled={i === 0} onClick={() => i > 0 && move(i, -1)}>
                  <UpIcon />
                </button>
                <button className="icon-button" type="button" aria-label={t("setup.moveDown", { name: names[id]!.realName })} aria-disabled={i === ids.length - 1} onClick={() => i < ids.length - 1 && move(i, 1)}>
                  <DownIcon />
                </button>
              </>
            )}
          </li>
        ))}
      </ol>
      {host ? (
        <>
          <label htmlFor="dealer">{t(dealsCards(game.mode) ? "lobby.button" : "setup.dealer")}</label>
          <select id="dealer" value={state.button} onChange={(e) => order(ids, e.target.value)}>
            {ids.map((id) => (
              <option key={id} value={id}>
                {names[id]!.realName}
              </option>
            ))}
          </select>
          {dealsCards(game.mode) && <p className="help">{t("lobby.buttonHelp")}</p>}
          <button className="button wide" type="button" aria-disabled={ids.length < 2} onClick={() => ids.length >= 2 && control.send({ type: "deal" })}>
            {t(ids.length < 2 ? "lobby.needMore" : "between.deal", { number: 1 })}
          </button>
        </>
      ) : (
        <p>{t("lobby.wait", { name: names[operatorId]!.realName })}</p>
      )}
      {/* A real link, so the table stays open in this tab. */}
      <a className="text-link" href="/practice" target="_blank" rel="noreferrer">
        {t("lobby.practice")}
      </a>
      {seated && (
        <button className="button quiet wide" type="button" onClick={() => control.send({ type: "leave", player: me })}>
          {t("lobby.leave")}
        </button>
      )}
    </>
  );
}

function Watcher({ control, me }: { control: GameControl; me: string }) {
  const t = useText();
  const { state, names, paused, mode } = control.game;
  const others = state.seats.filter((s) => !s.left);
  const [after, setAfter] = useState("");
  const beside = others.some((s) => s.id === after) ? after : others.at(-1)!.id;
  if (state.seats.some((s) => s.id === me)) return <p className="help">{t("own.left")}</p>;
  return (
    <div className="watcher">
      <p>{t("own.watching")}</p>
      {state.seats.length < MAX_PLAYERS && !paused && !(state.tournament && state.handNumber > 0) && (
        <>
          {/* Online, nobody really sits beside anybody. */}
          {mode !== "online" && <label htmlFor="beside">{t("players.after")}</label>}
          {mode !== "online" && <select id="beside" value={beside} onChange={(e) => setAfter(e.target.value)}>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {names[s.id]!.realName}
              </option>
            ))}
          </select>}
          <button className="button wide" type="button" onClick={() => control.send({ type: "join", player: me, after: beside })}>
            {t("own.sit", { amount: state.buyIn })}
          </button>
          {state.handNumber > 0 && <p className="help">{t("own.sitHelp")}</p>}
        </>
      )}
    </div>
  );
}

/** Sound and buzz for someone the table is waiting for. */
export function useNudge(control: GameControl | null): void {
  const at = control?.nudged?.at;
  useEffect(() => {
    if (!at) return;
    navigator.vibrate?.([200, 100, 200]);
    playSound("nudge");
  }, [at]);
}

