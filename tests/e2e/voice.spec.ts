import { expect, test } from "@playwright/test";
import { openSemester, problems, SIZES, signInAs } from "./helpers";

test.use({ launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--disable-features=WebRtcHideLocalIpsWithMdns"] } });
test.describe.configure({ timeout: 60_000 });

test("two players talk directly, muted at first, and hear each other after unmuting", async ({ browser }) => {
  const phones = await Promise.all([0, 1].map(async () => (await browser.newContext({ viewport: SIZES.phone, permissions: ["microphone"] })).newPage()));
  const [ann, ben] = phones as [(typeof phones)[0], (typeof phones)[0]];
  for (const p of phones) {
    // Keeps every connection the page makes, so the test can look inside.
    await p.addInitScript(() => {
      const made: RTCPeerConnection[] = [];
      Object.assign(window, { made });
      const Real = RTCPeerConnection;
      const mics: MediaStreamTrack[] = [];
      const sockets: WebSocket[] = [];
      Object.assign(window, { mics, sockets });
      const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
      navigator.mediaDevices.getUserMedia = async (what) => {
        const stream = await ask(what);
        mics.push(...stream.getTracks());
        return stream;
      };
      const RealSocket = WebSocket;
      window.WebSocket = class extends RealSocket {
        constructor(url: string | URL) {
          super(url);
          sockets.push(this);
        }
      };
      window.RTCPeerConnection = class extends Real {
        constructor(config?: RTCConfiguration) {
          super({ ...config, iceServers: [] }); // nothing outside this computer is needed here
          made.push(this);
        }
      };
    });
  }
  await openSemester(ann);
  await signInAs(ann, 48);
  await ann.goto("/new/table?mode=online");
  await ann.getByRole("button", { name: "Open the table" }).click();
  const code = (await ann.locator(".invite-code strong").textContent())!;
  await signInAs(ben, 49);
  await ben.goto(`/join/${code}`);
  await ben.getByRole("button", { name: /Take a seat/ }).click();

  await ann.getByRole("button", { name: "Join voice chat" }).click();
  await expect(ann.getByText("Nobody else is yet")).toBeVisible();
  await ben.getByRole("button", { name: /Join voice chat \(in it now: 1\)/ }).click();
  await expect(ben.getByText(/Test .* \(muted\), Test .* \(muted\)/)).toBeVisible();
  const connected = (p: typeof ann) => p.evaluate(() => (window as unknown as { made: RTCPeerConnection[] }).made.at(-1)?.connectionState);
  await expect.poll(() => connected(ann), { timeout: 15_000 }).toBe("connected");
  await expect.poll(() => connected(ben)).toBe("connected");

  const loudness = (p: typeof ann) =>
    p.evaluate(async () => {
      const report = await (window as unknown as { made: RTCPeerConnection[] }).made.at(-1)!.getStats();
      return Math.max(0, ...[...report.values()].filter((s) => s.type === "inbound-rtp").map((s) => (s as { totalAudioEnergy?: number }).totalAudioEnergy ?? 0));
    });
  await ben.waitForTimeout(700);
  expect(await loudness(ben)).toBeLessThan(0.0001); // Ann is muted
  await ann.getByRole("button", { name: "Let them hear me" }).click();
  await expect.poll(() => loudness(ben), { timeout: 10_000 }).toBeGreaterThan(0.001);

  // A short break: both sides connect again by themselves, soon.
  await ben.evaluate(() => (window as unknown as { sockets: WebSocket[] }).sockets.at(-1)!.close());
  const connections = (p: typeof ann) => p.evaluate(() => (window as unknown as { made: RTCPeerConnection[] }).made.map((c) => c.connectionState));
  await expect.poll(async () => (await connections(ben)).join(), { timeout: 8_000 }).toBe("closed,connected");
  await expect.poll(() => loudness(ben), { timeout: 8_000 }).toBeGreaterThan(0.001);

  // The table stays in view with voice on, and so does nearly all of it while raising.
  await ann.getByRole("button", { name: "Start hand 1" }).click();
  await expect(ben.getByRole("button", { name: "Fair ✓" })).toBeVisible();
  const covered = (p: typeof ann) =>
    p.evaluate(() => {
      const top = document.querySelector(".panel")!.getBoundingClientRect().top;
      return [...document.querySelectorAll(".plate:not(.low)")].filter((el) => el.getBoundingClientRect().bottom > top + 1).length + (document.querySelector(".middle-pot")!.getBoundingClientRect().bottom > top ? 1 : 0);
    });
  const actor = await Promise.any(phones.map((p) => p.getByRole("button", { name: "Raise", exact: true }).waitFor().then(() => p)));
  await actor.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)));
  expect(await covered(actor)).toBe(0);
  expect(await problems(actor)).toEqual([]);
  await actor.screenshot({ path: "screenshots/phone-velvet-voice.png" });
  await actor.getByRole("button", { name: "Raise", exact: true }).click();
  expect(await covered(actor)).toBe(0);
  await expect(actor.getByRole("button", { name: /^(Mute me|Let them hear me)$/ })).toBeVisible();
  await actor.screenshot({ path: "screenshots/phone-velvet-voice-raise.png" });
  await actor.getByRole("button", { name: "Back", exact: true }).click();
  await actor.getByRole("button", { name: "Fold", exact: true }).click();

  // Ending the game lets go of every microphone.
  await ann.getByRole("button", { name: "Game menu" }).click();
  await ann.getByRole("button", { name: "End the game" }).click();
  await ann.getByRole("button", { name: "End the game for everyone" }).click();
  for (const p of phones) {
    await expect(p.getByRole("heading", { name: "Final result" })).toBeVisible();
    await expect.poll(() => p.evaluate(() => (window as unknown as { mics: MediaStreamTrack[] }).mics.map((m) => m.readyState).join())).toBe("ended");
    await expect.poll(async () => (await connections(p)).every((c) => c === "closed")).toBe(true);
  }
});

test("a microphone granted after leaving the page is given back", async ({ page }) => {
  await openSemester(page);
  await signInAs(page, 84);
  await page.addInitScript(() => {
    const ask = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (what) => {
      await new Promise<void>((go) => Object.assign(window, { allow: go }));
      const stream = await ask(what);
      Object.assign(window, { late: stream.getTracks()[0] });
      return stream;
    };
  });
  await page.goto("/new/table?mode=online");
  await page.getByRole("button", { name: "Open the table" }).click();
  await page.getByRole("button", { name: "Join voice chat" }).click();
  await page.waitForFunction(() => "allow" in window);
  await page.getByRole("link", { name: /Back to Play/ }).click();
  await page.evaluate(() => (window as unknown as { allow: () => void }).allow());
  await page.waitForFunction(() => (window as unknown as { late?: MediaStreamTrack }).late?.readyState === "ended");
  await page.goBack();
  await page.getByRole("button", { name: "Leave the table" }).click();
});

test("without a microphone there is a clear message, and in one room no voice chat at all", async ({ page }) => {
  await openSemester(page);
  await signInAs(page, 50);
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("no", "NotAllowedError"));
  });
  await page.goto("/new/table?mode=online");
  await page.getByRole("button", { name: "Open the table" }).click();
  await page.getByRole("button", { name: "Join voice chat" }).click();
  await expect(page.getByText("There’s no microphone to use")).toBeVisible();
  await page.getByRole("button", { name: "Leave the table" }).click();
  await page.goto("/new?place=together&have=neither&screen=no");
  await page.getByRole("button", { name: "Open the table" }).click();
  await expect(page.getByRole("button", { name: "Leave the table" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Join voice chat" })).toHaveCount(0);
  await page.getByRole("button", { name: "Leave the table" }).click();
});
