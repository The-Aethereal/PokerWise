import { expect, test } from "@playwright/test";
import { openSemester, SIZES, signInAs } from "./helpers";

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

  await ann.getByRole("button", { name: "Leave voice" }).click();
  await expect(ben.getByText("Nobody else is yet")).toBeVisible();
  await ben.getByRole("button", { name: "Leave voice" }).click();
  await ann.getByRole("button", { name: "Start hand 1" }).click(); // the game never depended on it
  await expect(ben.getByRole("button", { name: "Fair ✓" })).toBeVisible();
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
