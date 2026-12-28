import { expect, it } from "vitest";
import { nextStep, readAnswers } from "../../src/client/modes";

it.each([
  ["", { ask: "place" }],
  ["place=apart", { mode: "online" }],
  ["place=together", { ask: "have" }],
  ["place=together&have=neither", { ask: "screen" }],
  ["place=together&have=neither&screen=yes", { mode: "table-screen" }],
  ["place=together&have=neither&screen=no", { mode: "online" }],
  ["place=together&have=chips", { ask: "screen" }],
  ["place=together&have=chips&screen=yes", { mode: "table-screen" }],
  ["place=together&have=cards", { ask: "phones" }],
  ["place=together&have=cards&phones=one", { mode: "one-phone" }],
  ["place=together&have=cards&phones=own", { mode: "own-phones" }],
  ["place=together&have=both", { mode: "ledger-only" }],
  ["place=nonsense", { ask: "place" }],
])("%s leads to %o", (search, step) => expect(nextStep(readAnswers(search))).toEqual(step));
