import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import type { SeenCard } from "../../cards/fair";
import { apply, createGame, potTotal } from "../../engine/engine";
import type { Command, GameState } from "../../engine/types";
import type { GameView } from "../../shared/games";
import { BackIcon, HelpIcon } from "../art/icons";
import { MyCards } from "../game/Dealt";
import { Felt } from "../game/Felt";
import { useText } from "../i18n";
import { BRAND } from "../Shell";
import { HelpSheet } from "./Help";
import { Rich } from "./Terms";

const ME = "me";
const MAYA = "maya";
const KABIR = "kabir";
type Move = "fold" | "check" | "call" | "raise";

const seen = (card: string, dealt: number): SeenCard => ({ dealt, card, salt: "", proof: [] });
const MINE = [seen("Kh", 0), seen("Ks", 1)];
const HIS = [seen("9d", 2), seen("7s", 3)];
const BOARD = ["Kd", "7c", "2s", "9h", "3c"].map((c, i) => seen(c, 4 + i));

interface Step {
  key: "preflop" | "flop" | "turn" | "river";
  /** What this step teaches people to press, and the bet it means. */
  right: Move;
  to?: number;
  /** What the others do afterwards. */
  then: Command[];
}

/** One hand, always the same. It runs on the real rules, so nothing here can differ from a real game. */
const STEPS: Step[] = [
  { key: "preflop", right: "raise", to: 60, then: [{ type: "fold", player: MAYA }, { type: "call", player: KABIR }, { type: "check", player: KABIR }] },
  { key: "flop", right: "raise", to: 80, then: [{ type: "call", player: KABIR }, { type: "raise", player: KABIR, to: 100 }] },
  { key: "turn", right: "call", then: [{ type: "check", player: KABIR }] },
  { key: "river", right: "raise", to: 150, then: [{ type: "call", player: KABIR }, { type: "award", pot: 0, winners: [ME] }] },
];

const start = (): GameState => apply(createGame({ players: [ME, MAYA, KABIR], firstDealer: ME, buyIn: 500, blinds: { smallBlind: 10, bigBlind: 20, ante: 0 } }), { type: "deal" }).state;
const run = (state: GameState, commands: Command[]) => commands.reduce((s, c) => apply(s, c).state, state);

export function Practice() {
  const t = useText();
  const [step, setStep] = useState(0);
  const [state, setState] = useState(start);
  const [wrong, setWrong] = useState<Move | null>(null);
  const [help, setHelp] = useState(false);
  const words = useRef<HTMLHeadingElement>(null);
  const now = STEPS[step];
  const over = now === undefined;

  useEffect(() => {
    document.title = `${t("practice.title")} · ${BRAND}`;
  }, [t]);
  useEffect(() => {
    if (step > 0) words.current?.focus();
  }, [step]);

  const boardSize = over ? 5 : [0, 3, 4, 5][step]!;
  const names = { [ME]: t("practice.you"), [MAYA]: t("practice.maya"), [KABIR]: t("practice.kabir") };
  const view: GameView = {
    id: "",
    mode: "online",
    code: null,
    version: 0,
    turn: 0,
    startedAt: 0,
    state,
    undoSteps: 0,
    operatorId: ME,
    names: Object.fromEntries(Object.entries(names).map(([id, realName]) => [id, { realName, nickname: null, avatar: id === MAYA ? 2 : id === KABIR ? 1 : 0 }])),
    turnSince: 0,
    gone: {},
    paused: false,
    vote: null,
    chosen: [],
    disagreed: false,
    voice: false,
    offer: null,
    clock: null,
    mayRabbit: false,
    seal: null,
    cards: { fair: { handId: "", roots: { A: "", B: "" }, order: [], commits: {}, values: {}, unused: { cards: [], salts: [] } }, board: BOARD.slice(0, boardSize), board2: [], rabbit: [], shown: over ? { [ME]: MINE, [KABIR]: HIS } : {}, mine: MINE },
    now: 0,
  };

  const press = (move: Move) => {
    if (!now) return;
    if (move !== now.right) return setWrong(move);
    setWrong(null);
    const mine: Command = move === "raise" ? { type: "raise", player: ME, to: now.to! } : { type: move, player: ME };
    setState(run(state, [mine, ...now.then]));
    setStep(step + 1);
  };
  const again = () => {
    setStep(0);
    setState(start());
    setWrong(null);
  };
  const me = state.seats[0]!;
  const owed = (state.hand?.currentBet ?? 0) - me.bet;

  return (
    <div className="game practice">
      <header className="game-bar">
        <Link className="icon-button" href="/" aria-label={t("practice.leave")}>
          <BackIcon />
        </Link>
        <h1>{t("practice.title")}</h1>
        <button className="icon-button" type="button" aria-label={t("help.title")} onClick={() => setHelp(true)}>
          <HelpIcon />
        </button>
      </header>
      <Felt game={view} me={ME} />
      <main className="panel">
        <MyCards game={view} mine={MINE} folded={false} />
        <h2 ref={words} tabIndex={-1}>
          {over ? t("practice.done.title") : t(`practice.${now.key}.title`)}
        </h2>
        <p>
          <Rich text={over ? t("practice.done.text", { amount: me.stack - 500 }) : t(`practice.${now.key}.text`, { pot: potTotal(state) })} />
        </p>
        {wrong && (
          <p className="panel-notice" role="alert">
            {t(`practice.not.${wrong}`)}
          </p>
        )}
        {over ? (
          <div className="actions two-equal">
            <button className="button quiet" type="button" onClick={again}>
              {t("practice.again")}
            </button>
            <Link className="button" href="/new">
              {t("play.start")}
            </Link>
          </div>
        ) : (
          <div className="actions">
            <button className="button quiet" type="button" onClick={() => press("fold")}>
              {t("act.fold")}
            </button>
            <button className={now.right === "raise" ? "button quiet" : "button"} type="button" onClick={() => press(owed > 0 ? "call" : "check")}>
              {owed > 0 ? t("act.call", { amount: owed }) : t("act.check")}
            </button>
            <button className={now.right === "raise" ? "button" : "button quiet"} type="button" onClick={() => press("raise")}>
              {t(state.hand!.currentBet > 0 ? "act.raiseTo" : "act.betTo", { amount: now.to ?? 200 })}
            </button>
          </div>
        )}
      </main>
      {help && <HelpSheet onClose={() => setHelp(false)} />}
    </div>
  );
}
