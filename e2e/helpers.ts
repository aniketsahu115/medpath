import { expect, type Page } from "@playwright/test";
import pg from "pg";
pg.types.setTypeParser(1700, Number);
export const pool = new pg.Pool({ connectionString: process.env.TEST_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres", max: 2 });
export const one = async (q: string, a: unknown[] = []) => (await pool.query(q, a)).rows[0];
export async function signIn(page: Page, who: "owner" | "store" | "lab" | "doctor") {
  await page.goto("/login");
  await page.getByLabel("Email").fill(`${who}@demo.test`);
  await page.getByLabel("Password").fill(process.env.SETUP_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}
/** The page itself must never scroll sideways; only tables may. */
export const noOverflow = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `sideways scroll on ${page.url()}`).toBeLessThanOrEqual(0);
