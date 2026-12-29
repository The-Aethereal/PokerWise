import { useEffect, useRef, useState } from "react";
import type { Game } from "../../ledger/book";
import { fingerprint } from "../../ledger/chain";
import { scriptFamily } from "../fonts";
import { download } from "../download";
import { chips, signed, useText, type TextKey } from "../i18n";
import { BRAND } from "../Shell";
import { awardLine, useSummary } from "./Night";
import { useLedger } from "./store";
import { gameTitle } from "./titles";

const WIDTH = 1080;
const ROW = 92;
/** With the letters of the chosen language, if our fonts lack them. */
const fonts = () => {
  const script = scriptFamily();
  const more = script ? `, ${script}` : "";
  return { display: `"Young Serif"${more}, Georgia, serif`, body: `"Instrument Sans Variable"${more}, system-ui, sans-serif` };
};

/** The result as a picture. Once it is in the group chat, its code is a copy nobody here can change. */
export function ShareImage({ game, semester, hash }: { game: Game; semester: string; hash: string }) {
  const t = useText();
  const canvas = useRef<HTMLCanvasElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState<TextKey | null>(null);
  const title = gameTitle(t, game.result);
  const { data } = useLedger();
  const summary = useSummary(game.result.game);

  useEffect(() => {
    let current = true;
    const paint = async () => {
      // Canvas text does not wait for fonts by itself.
      const { display, body } = fonts();
      const picture: Picture = {
        title,
        semester,
        rows: game.players.map((p) => ({ name: p.name, bought: p.boughtIn, final: p.stack })),
        head: [t("net.player"), t("net.bought"), t("net.final"), t("net.net")],
        corrected: game.corrections.length > 0 ? t("game.corrected") : null,
        entry: t("game.entry", { number: game.latest }),
        code: fingerprint(hash),
        awards: (summary?.awards ?? []).slice(0, 4).map((a) => awardLine(t, a, data?.names[a.player]?.realName ?? "")),
      };
      // Some fonts arrive in pieces, each holding only certain letters, so every word drawn is named here.
      const words = JSON.stringify(picture);
      await Promise.all([`400 48px ${display}`, `400 32px ${body}`, `700 32px ${body}`].map((f) => document.fonts.load(f, words))).catch(() => {});
      if (!current || !canvas.current) return;
      draw(canvas.current, picture);
      canvas.current.toBlob((blob) => current && blob && setFile(new File([blob], `${BRAND}-${game.latest}.png`, { type: "image/png" })), "image/png");
    };
    void paint();
    const themes = new MutationObserver(() => void paint());
    themes.observe(document.documentElement, { attributeFilter: ["data-theme", "lang"] });
    return () => {
      current = false;
      themes.disconnect();
    };
  }, [game, semester, hash, title, t, summary]);

  const canShare = file !== null && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
  const canCopy = typeof ClipboardItem === "function" && Boolean(navigator.clipboard?.write);

  async function share() {
    setNote(null);
    try {
      await navigator.share({ files: [file!], title });
    } catch (error) {
      if ((error as Error).name !== "AbortError") setNote("share.failed"); // closing the share sheet is not a failure
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": file! })]);
      setNote("share.copied");
    } catch {
      setNote("share.failed");
    }
  }

  return (
    <section className="ledger-section share">
      <h2>{t("share.title")}</h2>
      <canvas ref={canvas} role="img" aria-label={t("share.alt", { title })} />
      <div className="button-row">
        {canShare && (
          <button className="button" type="button" onClick={share}>
            {t("share.whatsapp")}
          </button>
        )}
        <button className={canShare ? "button quiet" : "button"} type="button" aria-disabled={!file} onClick={() => file && download(file, file.name)}>
          {t("share.download")}
        </button>
        {canCopy && (
          <button className="button quiet" type="button" aria-disabled={!file} onClick={() => file && copy()}>
            {t("share.copy")}
          </button>
        )}
      </div>
      <p className="help">{t("share.help")}</p>
      <p className="status" role="status">
        {note && t(note)}
      </p>
    </section>
  );
}

interface Picture {
  title: string;
  semester: string;
  rows: { name: string; bought: number; final: number }[];
  head: string[];
  corrected: string | null;
  entry: string;
  code: string;
  awards: { title: string; line: string }[];
}

function draw(canvas: HTMLCanvasElement, p: Picture): void {
  const rows = [...p.rows].sort((a, b) => b.final - b.bought - (a.final - a.bought));
  const top = 330;
  const bottom = top + 70 + rows.length * ROW;
  canvas.width = WIDTH;
  const awards = p.awards.length > 0 ? 40 + p.awards.length * 92 : 0;
  canvas.height = bottom + 210 + awards;
  const c = canvas.getContext("2d")!;
  const style = getComputedStyle(document.documentElement);
  // Only the five base colours, which every browser's canvas understands.
  const [bg, felt, accent, text] = ["--bg", "--felt", "--accent", "--text"].map((name) => style.getPropertyValue(name).trim()) as [string, string, string, string];

  const write = (words: string, x: number, y: number, font: string, size: number, colour: string, align: CanvasTextAlign = "left", room = Infinity, fade = 1) => {
    c.textAlign = align;
    c.fillStyle = colour;
    c.globalAlpha = fade;
    let px = size;
    do c.font = font.replace("SIZE", `${px}px`);
    while (c.measureText(words).width > room && --px > size * 0.6);
    let shown = words;
    while (c.measureText(shown).width > room && shown.length > 1) shown = `${[...shown.replace(/…$/, "")].slice(0, -1).join("")}…`;
    c.fillText(shown, x, y);
    c.globalAlpha = 1;
  };
  const family = fonts();
  const display = `400 SIZE ${family.display}`;
  const plain = `450 SIZE ${family.body}`;
  const bold = `700 SIZE ${family.body}`;

  c.fillStyle = bg;
  c.fillRect(0, 0, WIDTH, canvas.height);
  write(BRAND, 70, 112, display, 52, accent);
  write(p.semester, WIDTH - 70, 112, plain, 34, text, "right", 560, 0.75);
  write(p.title, 70, 200, display, 50, text, "left", WIDTH - 140);
  if (p.corrected) write(p.corrected, 70, 252, bold, 30, accent);

  // The felt, inside a rail like the tables in the app.
  const panel = (inset: number, colour: string, fade = 1) => {
    c.fillStyle = colour;
    c.globalAlpha = fade;
    c.beginPath();
    c.roundRect(40 + inset, top - 50 + inset, WIDTH - 80 - inset * 2, bottom - top + 70 - inset * 2, 70 - inset);
    c.fill();
    c.globalAlpha = 1;
  };
  panel(0, accent, 0.22);
  panel(16, felt);

  const columns = [680, 830, 985] as const;
  p.head.forEach((h, i) => write(h, i === 0 ? 100 : columns[i - 1]!, top + 36, plain, 30, text, i === 0 ? "left" : "right", i === 0 ? 400 : 140, 0.85));
  rows.forEach((r, i) => {
    const y = top + 70 + i * ROW;
    c.fillStyle = text;
    c.globalAlpha = 0.18;
    c.fillRect(100, y - 8, WIDTH - 200 + 5, 2);
    c.globalAlpha = 1;
    const net = r.final - r.bought;
    write(r.name, 100, y + 52, bold, 40, text, "left", 430);
    write(chips(r.bought), columns[0], y + 52, plain, 36, text, "right", 140);
    write(chips(r.final), columns[1], y + 52, plain, 36, text, "right", 140);
    write(signed(net), columns[2], y + 52, bold, 42, net > 0 ? accent : text, "right", 145);
  });

  p.awards.forEach(({ title, line }, i) => {
    const y = bottom + 100 + i * 92;
    write(title, 70, y, display, 40, accent, "left", WIDTH - 140);
    write(line, 70, y + 38, plain, 30, text, "left", WIDTH - 140, 0.85);
  });

  write(p.entry, 70, bottom + awards + 110, plain, 34, text, "left", 500, 0.85);
  write(p.code, 70, bottom + awards + 160, '600 SIZE ui-monospace, "Roboto Mono", Menlo, monospace', 44, accent);
}
