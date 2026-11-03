import type { Party } from "@/lib/types";

function normalize(text: string) {
  return text
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[“”"'’!?,.।]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Parties whose name, alias or first name appears in the text (best score only, ties included). */
export function matchParties(text: string, parties: Party[]) {
  const s = ` ${normalize(text)} `;
  const scored = parties
    .map((p) => {
      const name = normalize(p.name);
      const alias = normalize(p.alias ?? "");
      let score = 0;
      if (s.includes(` ${name} `)) score = 100;
      else if (alias && s.includes(` ${alias} `)) score = 80;
      else {
        const first = name.split(" ")[0];
        if (first.length > 2 && s.includes(` ${first} `)) score = 50;
      }
      return { p, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return [];
  const top = scored[0].score;
  return scored.filter((x) => x.score === top).map((x) => x.p);
}
