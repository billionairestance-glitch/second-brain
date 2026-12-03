// Run: node supabase/functions/_tests/summary.test.ts
import { fallbackSummary } from "../_shared/summary.ts";

let failed = 0;
function check(name: string, cond: boolean, extra = "") {
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  -> " + extra : ""}`);
  if (!cond) failed++;
}

const transcript = `[FAKE TRANSCRIPT FOR TESTING]
Attendees: Me (consultant), Ana Petrovic (founder).

Me: Did you get a chance to review the Growth Sprint proposal?
Ana: Yes. The scope is right. The question was price.
Me: Given you start in January I can do 4,800.`;
const t = fallbackSummary("Pricing call", transcript)!;
check("skips banner + attendees, strips speakers", t === "Did you get a chance to review the Growth Sprint proposal? Yes.", t);

const doc = "Offer Ladder is a three-rung framework.\n\nRung 1, the Diagnostic: a two-week audit. Rung 2 is more.";
const d = fallbackSummary("Offer Ladder", doc)!;
check("first two sentences of a doc", d === "Offer Ladder is a three-rung framework. Rung 1, the Diagnostic: a two-week audit.", d);

const long = "word ".repeat(400) + ".";
const l = fallbackSummary("x", long)!;
check("capped at 320 chars", l.length <= 320 && l.endsWith("…"), String(l.length));
const offer = "Growth Sprint is a 90-day engagement.\nPrice range: 4,000 to 6,000 EUR per month.";
const o = fallbackSummary("Growth Sprint", offer)!;
check("keeps doc labels", o === "Growth Sprint is a 90-day engagement. Price range: 4,000 to 6,000 EUR per month.", o);
check("empty body falls back to title", fallbackSummary("Just a title", "   ") === "Just a title");
check("no punctuation still summarised", (fallbackSummary("t", "a short line without a period") ?? "") === "a short line without a period");

console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
if (failed) process.exit(1);
