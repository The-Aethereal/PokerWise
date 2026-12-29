/** Sounds, buzzes and small choices that belong to this device. */
import { useEffect, useRef, useSyncExternalStore } from "react";
import type { GameView } from "../../shared/games";

type Choice = "sounds" | "throws";
const listeners = new Set<() => void>();
const choices: Record<Choice, boolean> = { sounds: read("sounds"), throws: read("throws") };

function read(name: Choice): boolean {
  try {
    return localStorage.getItem(`pokerwise.${name}`) !== "off";
  } catch {
    return true;
  }
}

export function setChoice(name: Choice, on: boolean): void {
  choices[name] = on;
  try {
    localStorage.setItem(`pokerwise.${name}`, on ? "on" : "off");
  } catch {
    // Storage is blocked. The choice lasts until the page closes.
  }
  for (const tell of listeners) tell();
}

export const useChoice = (name: Choice) =>
  useSyncExternalStore(
    (tell) => {
      listeners.add(tell);
      return () => listeners.delete(tell);
    },
    () => choices[name],
  );

export type Sound = "card" | "chip" | "turn" | "win" | "splat" | "nudge";

let audio: AudioContext | null = null;

/** Every sound is made here, so there is nothing to download. Browsers stay silent until the first tap. */
export function play(sound: Sound): void {
  if (!choices.sounds) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
    const at = audio.currentTime;
    if (sound === "card") rustle(audio, at, 0.09, 2600);
    if (sound === "splat") rustle(audio, at, 0.18, 500);
    if (sound === "chip") [0, 0.045, 0.08].forEach((d, i) => tone(audio!, at + d, 2100 + i * 240, 0.05, 0.08));
    if (sound === "turn") [0, 0.13].forEach((d, i) => tone(audio!, at + d, i ? 784 : 587, 0.22, 0.16));
    if (sound === "win") [0, 0.1, 0.2, 0.32].forEach((d, i) => tone(audio!, at + d, [523, 659, 784, 1047][i]!, 0.3, 0.14));
    if (sound === "nudge") [0, 0.2].forEach((d) => tone(audio!, at + d, 660, 0.18, 0.25));
  } catch {
    // No sound here. Nothing in the game depends on it.
  }
}

function tone(ctx: AudioContext, at: number, frequency: number, length: number, loudness: number): void {
  const source = ctx.createOscillator();
  const gain = ctx.createGain();
  source.type = "triangle";
  source.frequency.value = frequency;
  gain.gain.setValueAtTime(loudness, at);
  gain.gain.exponentialRampToValueAtTime(0.0008, at + length);
  source.connect(gain).connect(ctx.destination);
  source.start(at);
  source.stop(at + length);
}

function rustle(ctx: AudioContext, at: number, length: number, frequency: number): void {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.value = frequency;
  gain.gain.value = 0.5;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(at);
}

/** Plays what has just changed at the table. */
export function useTableSounds(game: GameView | null, me: string): void {
  const before = useRef<{ pot: number; cards: number; hand: number; mine: boolean; phase: string } | null>(null);
  useEffect(() => {
    if (!game) return;
    const { state, cards } = game;
    const now = {
      pot: state.seats.reduce((n, s) => n + s.inPot, 0),
      cards: (cards?.board.length ?? 0) + (cards?.board2.length ?? 0) + Object.keys(cards?.shown ?? {}).length,
      hand: state.handNumber,
      mine: game.mode !== "real-cards-one-phone" && state.phase === "betting" && state.hand!.toAct === me,
      phase: state.phase,
    };
    const old = before.current;
    before.current = now;
    if (!old) return; // just opened
    if (now.mine && !old.mine) {
      play("turn");
      navigator.vibrate?.(120);
    } else if (now.phase === "between" && old.phase !== "between" && state.hand?.pots.some((p) => p.shares?.some((s) => s.id === me))) play("win");
    else if (now.hand > old.hand || now.cards > old.cards) play("card");
    else if (now.pot > old.pot) play("chip");
  }, [game, me]);
}
