import { expect, test } from "@playwright/test";
import { contact, site } from "../../src/data/site";
import { projects } from "../../src/data/projects";
import { publishedPosts } from "../../src/data/posts";
import { ppeDemo } from "../../src/data/ppeDemo";

test("hero H1 is the pitch from site data", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(site.pitch);
  await expect(page.getByText(contact.framing).first()).toBeVisible();
});

test("the hero lens runs a real edge filter over the headline and follows the pointer", async ({ page }) => {
  await page.goto("/");
  const headline = page.getByTestId("sobel-headline");
  await expect(headline).toHaveAttribute("data-state", "live", { timeout: 15_000 });
  await expect(page.getByText(/megapixels in [\d.]+ ms/).filter({ visible: true })).toBeVisible();

  const readout = headline.getByText(/% edge px/);
  const atRest = Number((await readout.innerText()).replace(/[^\d.]/g, ""));
  expect(atRest).toBeGreaterThan(0);

  const box = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  const lens = readout.locator("xpath=..");
  const before = await lens.evaluate((el) => getComputedStyle(el).transform);
  await page.mouse.move(box.x + box.width * 0.2, box.y + box.height * 0.85, { steps: 6 });
  await expect.poll(() => lens.evaluate((el) => getComputedStyle(el).transform)).not.toBe(before);
});

test("scrolling under a still pointer leaves the hero lens on its words", async ({ page }) => {
  await page.goto("/");
  const headline = page.getByTestId("sobel-headline");
  await expect(headline).toHaveAttribute("data-state", "live", { timeout: 15_000 });
  const box = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
  const lens = headline.getByText(/% edge px/).locator("xpath=..");
  const at = { x: Math.round(box.x + box.width * 0.5), y: Math.round(box.y + box.height * 0.15) };
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await page.waitForTimeout(600);
  const settled = await lens.evaluate((el) => el.style.transform);

  // The page moves the last line under the pointer. Browsers then fire a move at the same client point.
  await page.mouse.wheel(0, box.height * 0.6);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(box.height * 0.5);
  await headline.dispatchEvent("pointermove", { clientX: at.x, clientY: at.y, pointerType: "mouse", bubbles: true });
  await page.waitForTimeout(400);
  expect(await lens.evaluate((el) => el.style.transform)).toBe(settled);
});

test("the kernel switch runs a different filter and the readout names what it measures", async ({ page }) => {
  await page.goto("/");
  const headline = page.getByTestId("sobel-headline");
  await expect(headline).toHaveAttribute("data-state", "live", { timeout: 15_000 });
  const kernels = page.getByRole("group", { name: "Kernel" });
  await expect(kernels.getByRole("button", { name: "Sobel" })).toHaveAttribute("aria-pressed", "true");

  await kernels.getByRole("button", { name: "Laplacian" }).click();
  await expect(kernels.getByRole("button", { name: "Laplacian" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#top [aria-live]")).toContainText(/ran a 3×3 Laplacian filter over this headline, [\d.]+ megapixels in [\d.]+ ms/);
  await expect(headline.getByText("Laplacian 3×3")).toBeAttached();

  // A blur has no edges, so its readout is mean ink under the window.
  await kernels.getByRole("button", { name: "Gaussian" }).click();
  await expect(headline.getByText(/% ink$/)).toBeAttached();
  await expect(headline.getByText(/% edge px/)).toHaveCount(0);
});

test("the hero entrance hands every element back fully visible", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).not.toHaveClass(/\bintro\b/);
  for (const el of await page.locator("[data-intro]").all()) {
    if ((await el.getAttribute("data-intro")) === "ping") continue;
    await expect(el).toHaveCSS("opacity", "1");
  }
});

test("nav anchor scrolls to the work section", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Work" }).click();
  await expect(page).toHaveURL(/#work$/);
  await expect(page.locator("#work")).toBeInViewport();
});

test("the nav keeps its backing all the way to the page end", async ({ page }) => {
  await page.goto("/");
  const bar = page.locator("header > div").first();
  await expect(bar).not.toHaveClass(/backdrop-blur/);
  await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await expect(bar).toHaveClass(/backdrop-blur/);
});

test("résumé links point at the PDF", async ({ page }) => {
  await page.goto("/");
  for (const link of await page.getByRole("link", { name: "Résumé" }).all()) {
    await expect(link).toHaveAttribute("href", site.resume);
  }
});

test.describe("theme", () => {
  test.use({ colorScheme: "light" });

  test("toggle switches to dark and persists across reload", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("theme-toggle").first().click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/dark/);
  });
});

test("work lists every project, leading with the PPE case study", async ({ page }) => {
  await page.goto("/");
  const entries = page.locator("#work article");
  await expect(entries).toHaveCount(projects.length);
  await expect(entries.first()).toContainText("Semi-Supervised PPE Detection");
  await expect(entries.first()).toContainText("+0.128");
});

test("the training curve has a full table view of the real log", async ({ page }) => {
  await page.goto("/");
  const work = page.locator("#work");
  await work.getByText("View as table").click();
  await expect(work.locator("table tbody tr")).toHaveCount(50);
  await expect(work.locator("table tbody tr").last()).toContainText("0.614");
});

test("the training curve is a keyboard slider over the real log", async ({ page }) => {
  await page.goto("/");
  const slider = page.locator("#work").getByRole("slider", { name: "Training epoch" });
  await slider.focus();
  await expect(slider).toHaveAttribute("aria-valuenow", "50");
  await page.keyboard.press("PageDown");
  await expect(slider).toHaveAttribute("aria-valuenow", "40");
  // Epoch 40 is the best epoch of the log, the one the ablation quotes.
  await expect(slider).toHaveAttribute("aria-valuetext", /^Epoch 40: mAP@50 0\.621,/);
  await page.keyboard.press("Home");
  await expect(slider).toHaveAttribute("aria-valuenow", "1");
});

test("a FinRAG-ID tool points at the stages it runs in", async ({ page }) => {
  await page.goto("/");
  const finrag = page.locator("article", { hasText: "FinRAG-ID" });
  const ragas = finrag.getByRole("button", { name: /^RAGAS\s*, used in Evaluate$/ });
  await ragas.click();
  await expect(ragas).toHaveAttribute("aria-pressed", "true");
  await expect(finrag.locator('[data-step][data-state="on"]')).toHaveText([/Evaluate/]);
  await expect(finrag.locator('[data-step][data-state="dim"]')).toHaveCount(3);
  await ragas.click();
  await expect(ragas).toHaveAttribute("aria-pressed", "false");
  // Unpinned, the stages clear once the tool is neither hovered nor focused.
  await page.mouse.move(0, 0);
  await ragas.blur();
  await expect(finrag.locator('[data-step][data-state="idle"]')).toHaveCount(4);
});

test("every index sketch says it is a schematic", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#work figcaption", { hasText: /^Schematic · / })).toHaveCount(5);
});

test("the page closes with the POV statement and one email action", async ({ page }) => {
  await page.goto("/");
  const contact = page.locator("#contact");
  await expect(contact.getByRole("heading", { level: 2 })).toHaveText(
    "Clean the data. Fight the training run. Ship the server.",
  );
  await expect(contact.getByRole("link", { name: new RegExp(site.email) })).toHaveAttribute(
    "href",
    `mailto:${site.email}`,
  );
});

test("the PPE case study links to its write-up, which draws the real figures", async ({ page }) => {
  const post = publishedPosts.find((p) => p.project === projects[0].title)!;
  await page.goto("/");
  await page.locator("#work").getByRole("link", { name: "Read the write-up" }).click();
  await expect(page).toHaveURL(new RegExp(`${post.href}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(post.title);
  await expect(page.getByRole("slider", { name: "Training epoch" })).toHaveAttribute("aria-valuenow", "50");
  await expect(page.locator("[data-bar]")).toHaveCount(projects[0].ablation!.rows.length);
  await expect(page.getByRole("link", { name: /Code, notebook and training log/ })).toBeVisible();
});

for (const width of [320, 1024]) {
  test(`a write-up has no horizontal scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(publishedPosts[0].href);
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  });
}

test("the PPE detector shows only once its weights are published, and loads nothing before a photo", async ({ page }) => {
  const modelRequests: string[] = [];
  page.on("request", (r) => {
    if (/\/models\/|onnxruntime|\.wasm/.test(r.url())) modelRequests.push(r.url());
  });
  await page.goto("/");
  await page.locator("#work").scrollIntoViewIfNeeded();
  await expect(page.getByTestId("ppe-demo")).toHaveCount(ppeDemo.published ? 1 : 0);
  expect(modelRequests).toEqual([]);
});

test("a sample photo runs the real model and numbers each person", async ({ page }) => {
  test.skip(!ppeDemo.published, "the detector is not published");
  test.setTimeout(180_000);
  await page.goto("/");
  const demo = page.getByTestId("ppe-demo");
  await demo.scrollIntoViewIfNeeded();
  await demo.getByRole("button", { name: `Run the detector on ${ppeDemo.samples[0].alt}` }).click();
  await expect(demo.getByText(/of \d+ (person|people) compliant\./)).toBeVisible({ timeout: 150_000 });
  await expect(demo.getByText(/^Person 1:/)).toBeVisible();

  const confSlider = demo.getByRole("slider", { name: /^Confidence/ });
  await expect(confSlider).toBeVisible();
  await confSlider.fill("0.75");
  await expect(demo.getByRole("button", { name: "Reset to detect.py" })).toBeVisible();
  await demo.getByRole("button", { name: "Reset to detect.py" }).click();
  await expect(demo.getByRole("button", { name: "Reset to detect.py" })).toHaveCount(0);
});

test("writing nav, /writing index, and /feed.xml RSS work without horizontal overflow", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.locator('nav[aria-label="Main"]').getByRole("link", { name: "Writing" }).click();
  await expect(page).toHaveURL(/\/writing$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Notes from the training log.");
  for (const post of publishedPosts) {
    await expect(page.getByRole("link", { name: post.title })).toBeVisible();
  }

  await page.setViewportSize({ width: 320, height: 900 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);

  const feedRes = await request.get("/feed.xml");
  expect(feedRes.status()).toBe(200);
  expect(feedRes.headers()["content-type"]).toContain("application/rss+xml");
  const rss = await feedRes.text();
  for (const post of publishedPosts) expect(rss).toContain(post.href);
});

test("the LeadAttnResNet bench runs real Fold-10 12-lead ONNX inference and electrode detachment at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.goto("/");
  const bench = page.getByTestId("ecg-demo");
  await bench.scrollIntoViewIfNeeded();
  await bench.getByRole("button", { name: /CLBBB/ }).click();
  await expect(bench.getByText(/12\/12 electrodes active/)).toBeVisible({ timeout: 60_000 });
  await expect(bench.getByText("Fold-10 label")).toBeVisible();
  await expect(bench.getByRole("gridcell")).toHaveCount(144);

  await bench.getByRole("button", { name: "Detach Lead II (Einthoven)" }).click();
  await expect(bench.getByText(/11\/12 electrodes active/)).toBeVisible();

  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
});

test("the sitemap lists every published post", async ({ request }) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  for (const post of publishedPosts) expect(xml).toContain(post.href);
});

test.describe("mobile menu focus trap", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("traps focus while open and releases it on escape", async ({ page }) => {
    await page.goto("/");
    const header = page.locator("header");
    const menuButton = page.getByRole("button", { name: "Open menu" });

    await menuButton.click();
    await expect(page.locator("#mobile-menu").getByRole("link", { name: "Work" })).toBeFocused();

    for (let i = 0; i < 10; i++) {
      await page.keyboard.press("Tab");
      await expect(header.locator(":focus")).toBeVisible();
    }

    await page.keyboard.press("Escape");
    await expect(menuButton).toBeFocused();
    await expect(page.locator("#mobile-menu")).toBeHidden();
  });
});

test.describe("mobile tap targets", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("hero actions meet 44px hit areas", async ({ page }) => {
    await page.goto("/");
    const hero = page.locator("#top");
    for (const name of [/See the work/, /Résumé/]) {
      const box = await hero.getByRole("link", { name }).first().boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }
  });
});

for (const width of [320, 375, 768, 1024, 1440, 1920]) {
  test(`no horizontal scroll at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(page.getByTestId("sobel-headline")).toHaveAttribute("data-state", "live", { timeout: 15_000 });
    const overflow = () =>
      page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await overflow()).toBe(0);
    // Scroll-driven pieces (the training curve, the sign-off) have moved by the bottom of the page.
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await page.waitForTimeout(300);
    expect(await overflow()).toBe(0);
  });
}

test.describe("canvases follow the page", () => {
  test.use({ colorScheme: "light" });

  test("the sign-off redraws in the new theme's ink after a toggle", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("signoff")).toHaveAttribute("data-state", "ready");
    await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
    await page.getByTestId("theme-toggle").first().click();
    await expect(page.locator("html")).toHaveClass(/dark/);
    // Dark ink is near white; read the brightest opaque dot on the plate.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const c = document.querySelector<HTMLCanvasElement>('[data-testid="signoff"] canvas')!;
          const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
          let red = 0;
          for (let i = 3; i < d.length; i += 4 * 5) if (d[i] > 200) red = Math.max(red, d[i - 3]);
          return red;
        }),
      )
      .toBeGreaterThan(200);
  });

  test("a resize during the hero intro re-lays the filter at the new width", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/");
    const headline = page.getByTestId("sobel-headline");
    await expect(headline.locator('[data-scan="intro"]')).toHaveCSS("opacity", "1");
    await page.setViewportSize({ width: 900, height: 900 });
    await expect(headline).toHaveAttribute("data-state", "live", { timeout: 15_000 });
    const sizes = await headline.evaluate((el) => ({
      h1: el.querySelector("h1")!.getBoundingClientRect().width,
      plate: (el.querySelector("[aria-hidden]") as HTMLElement).getBoundingClientRect().width,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    expect(sizes.overflow).toBe(0);
    expect(sizes.plate - sizes.h1).toBeLessThan(80);
  });
});

test.describe("layout stability", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the hero does not shift while the filter loads", async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as { __cls: number };
      w.__cls = 0;
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) {
          if (!e.hadRecentInput) w.__cls += e.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto("/");
    await expect(page.getByTestId("sobel-headline")).toHaveAttribute("data-state", "live", { timeout: 15_000 });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThan(0.05);
  });
});
