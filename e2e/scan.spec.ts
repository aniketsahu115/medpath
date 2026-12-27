import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { barcodeVideo } from "./barcode";
import { pool, signIn } from "./helpers";
const file = join(tmpdir(), "medpath-ean.y4m"), code = barcodeVideo(file, "890123456789");
test.use({ launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${file}`] }, permissions: ["camera"] });
test("camera scan puts the right medicine on the bill", async ({ page }) => {
  await pool.query("update medicines set barcode=$1 where name='Cetzine 10'", [code]);
  await signIn(page, "store"); await page.goto("/billing"); await page.getByRole("button", { name: "Scan" }).click();
  await expect(page.locator("li", { hasText: "Cetzine 10" }).getByLabel("Units")).toHaveValue("10", { timeout: 15000 }); await expect(page.getByRole("dialog")).toHaveCount(0);
});
