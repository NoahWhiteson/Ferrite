import { isTauriApp } from "./projectPaths";

const ENDPOINT = "https://api.typesafe.ai/v1/systemone";
const MODEL = "jev-latest";

type NoulAnswer = { type?: string; noul?: number };
type SystemOneResponse = {
  answers?: Record<string, NoulAnswer | unknown>;
};

type NoulQuestion = {
  type: "noul";
  instructions: string;
};

async function transport(apiKey: string, payload: string): Promise<string> {
  if (isTauriApp()) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<string>("typesafe_system_one", {
      apiKey,
      body: payload,
    });
  }

  const res = await fetch(ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: payload,
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      text.slice(0, 280) || `TypeSafe API ${res.status}`,
    );
  }
  return text;
}

export async function postSystemOne(
  apiKey: string,
  body: { state: unknown; questions: Record<string, NoulQuestion> },
): Promise<SystemOneResponse> {
  const payload = JSON.stringify({ ...body, model: MODEL });
  let text: string;
  try {
    text = await transport(apiKey, payload);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/failed to fetch|network|load/i.test(message)) {
      throw new Error(
        "Could not reach TypeSafe. Use the Ferrite desktop app or check your connection.",
      );
    }
    throw err;
  }
  try {
    return JSON.parse(text) as SystemOneResponse;
  } catch {
    throw new Error("TypeSafe returned an invalid response.");
  }
}

export async function validateTypesafeToken(apiKey: string): Promise<void> {
  await postSystemOne(apiKey, {
    state: "Ferrite Jev connectivity check",
    questions: {
      reachable: {
        type: "noul",
        instructions: "This is a valid authenticated API request",
      },
    },
  });
}

function queryTerms(query: string): string[] {
  return query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 2);
}

export function rankPathsForQuery(paths: string[], query: string): string[] {
  const terms = queryTerms(query);
  return [...paths]
    .map((path) => {
      const blob = path.toLowerCase();
      let score = 0;
      for (const term of terms) {
        if (blob.includes(term)) score += 2;
      }
      return { path, score };
    })
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .map((r) => r.path);
}

function noulValue(answer: unknown): number | null {
  if (!answer || typeof answer !== "object") return null;
  const noul = (answer as NoulAnswer).noul;
  return typeof noul === "number" ? noul : null;
}

export async function jevSelectFilePaths(
  apiKey: string,
  userQuery: string,
  candidatePaths: string[],
): Promise<string[]> {
  const ranked = rankPathsForQuery(candidatePaths, userQuery).slice(0, 12);
  const questions: Record<string, NoulQuestion> = {};
  for (let i = 0; i < ranked.length; i += 1) {
    const path = ranked[i]!;
    questions[`f${i}`] = {
      type: "noul",
      instructions: `The repository file "${path}" must be read or edited to accomplish this task: ${userQuery}`,
    };
  }

  const res = await postSystemOne(apiKey, {
    state: { task: userQuery, files: ranked },
    questions,
  });

  const picked: string[] = [];
  for (let i = 0; i < ranked.length; i += 1) {
    const path = ranked[i]!;
    const p = noulValue(res.answers?.[`f${i}`]);
    if (p !== null && p >= 0.42) picked.push(path);
  }

  return picked.length ? picked.slice(0, 14) : ranked.slice(0, 4);
}