export type RubricFacts = {
  allowedNumbers?: number[];
  accountHost?: string;
  minUrlsBySection?: Record<string, number>;
  requiredHeadings?: string[];
};

export type Facts = {
  urls?: string[];
  numbers: Array<string | number>;
};

export type RubricResult = {
  ok: boolean;
  pass: boolean;
  failures: string[];
};

const DEFAULT_HEADINGS = ["Plan health", "Risks", "Integration catalog", "Recent decisions"];
const ITEM_URL = /https:\/\/[a-z0-9.-]+\.monday\.com\/boards\/\d+\/pulses\/\d+/gi;
const FORBIDDEN = /\b(NPS|ARR|MRR|CSAT|NRR|ACV)\b/i;
const MONEY = /\$[\d,.]+|\b\d+(?:\.\d+)?\s*(?:million|billion)\b/i;
const NUMBER = /\d+(?:\.\d+)?/g;

function isFacts(facts: RubricFacts | Facts): facts is Facts {
  return "numbers" in facts && Array.isArray((facts as Facts).numbers);
}

function stripUrls(text: string): string {
  return text.replace(ITEM_URL, " ").replace(/https?:\/\/\S+/gi, " ");
}

function claimLines(markdown: string): Array<{ line: number; text: string; section: string }> {
  let section = "";
  const out: Array<{ line: number; text: string; section: string }> = [];
  for (const [i, raw] of markdown.split(/\r?\n/).entries()) {
    const text = raw.trim();
    if (!text) continue;
    const heading = text.match(/^#{1,6}\s+(.*)/);
    if (heading) {
      section = heading[1].toLowerCase();
      continue;
    }
    if (/^[-*]{3,}$/.test(text) || /^```/.test(text) || text.startsWith(">")) continue;
    out.push({ line: i + 1, text, section });
  }
  return out;
}

export function scoreBrief(markdown: string, facts: RubricFacts | Facts): RubricResult {
  const failures: string[] = [];
  const headings = !isFacts(facts) && facts.requiredHeadings ? facts.requiredHeadings : DEFAULT_HEADINGS;
  const accountHost = (!isFacts(facts) && facts.accountHost) || "cameron.monday.com";
  const allowedNumbers = isFacts(facts)
    ? facts.numbers.map(String)
    : (facts.allowedNumbers ?? []).map(String);
  const minUrls = !isFacts(facts) ? facts.minUrlsBySection ?? {} : {};
  const allowed = new Set(allowedNumbers);
  const hostNeedle = `https://${accountHost}/boards/`;
  const lower = markdown.toLowerCase();

  for (const heading of headings) {
    if (!lower.includes(heading.toLowerCase())) {
      failures.push(`missing-heading: ${heading}`);
    }
  }

  for (const { line, text, section } of claimLines(markdown)) {
    if (FORBIDDEN.test(text)) {
      failures.push(`L${line} forbidden-token ${text.match(FORBIDDEN)?.[0]}`);
    }
    if (MONEY.test(text)) {
      failures.push(`L${line} invented-money / currency ${text}`);
    }
    if (!text.includes(hostNeedle)) {
      failures.push(`L${line} missing-citation: ${text}`);
    }

    const remainder = stripUrls(text);
    for (const n of remainder.match(NUMBER) ?? []) {
      if (!allowed.has(n) && !allowed.has(String(Number(n)))) {
        failures.push(`L${line} invented-number ${n} not in facts`);
      }
    }

    const urls = text.match(ITEM_URL) ?? [];
    const sectionKey = Object.keys(minUrls).find((key) => section.includes(key));
    const need = sectionKey ? minUrls[sectionKey] : undefined;
    const mentionsLink = /\b(link|linked|connect|block)/i.test(text);
    if ((need && urls.length < need) || (section.includes("risk") && mentionsLink && urls.length < 2)) {
      failures.push(`L${line} connect-board claim needs two item URLs`);
    }
  }

  return { ok: failures.length === 0, pass: failures.length === 0, failures };
}
