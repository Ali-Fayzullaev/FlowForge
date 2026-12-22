import { mkdirSync, writeFileSync } from "node:fs";
import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

// Report only known test names and timings, never browser state, payloads or OTPs.
export default class CiReport implements Reporter {
  private rows: { title: string; status: string; durationMs: number; retry: number }[] = [];
  onTestEnd(test: TestCase, result: TestResult) {
    this.rows.push({ title: test.title, status: result.status, durationMs: result.duration, retry: result.retry });
  }
  onEnd() {
    mkdirSync("playwright-report", { recursive: true });
    writeFileSync("playwright-report/checks.json", JSON.stringify(this.rows, null, 2));
  }
}
