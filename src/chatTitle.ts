import { chatTitleFromText } from "./chatStore";
import type { ChatCompletionAuth } from "./modelApi";
import { codexResponsesComplete } from "./openaiCodexStream";

const TITLE_SYSTEM = `You name chat threads in a coding assistant app.
Reply with ONLY a short title (3–7 words) summarizing the user's first message.
No quotes, no trailing punctuation, no preamble.`;

function cleanTitle(raw: string): string {
  const one = raw
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!one) return "";
  if (one.length <= 56) return one;
  return `${one.slice(0, 53)}…`;
}

export async function generateChatTitle(params: {
  auth: ChatCompletionAuth;
  model: string;
  userMessage: string;
  signal?: AbortSignal;
}): Promise<string> {
  const fallback = chatTitleFromText(params.userMessage);

  try {
    let raw = "";
    if (params.auth.transport === "codex_subscription") {
      raw = await codexResponsesComplete({
        accessToken: params.auth.accessToken,
        accountId: params.auth.accountId,
        model: params.model,
        maxOutputTokens: 32,
        signal: params.signal,
        messages: [
          { role: "system", content: TITLE_SYSTEM },
          { role: "user", content: params.userMessage },
        ],
      });
    } else {
      const res = await fetch(params.auth.url, {
        method: "POST",
        signal: params.signal,
        headers: {
          "Content-Type": "application/json",
          ...params.auth.headers,
        },
        body: JSON.stringify({
          model: params.model,
          stream: false,
          max_tokens: 32,
          temperature: 0.4,
          messages: [
            { role: "system", content: TITLE_SYSTEM },
            { role: "user", content: params.userMessage },
          ],
        }),
      });

      if (!res.ok) return fallback;

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      raw = data.choices?.[0]?.message?.content ?? "";
    }

    const title = cleanTitle(raw);
    return title || fallback;
  } catch {
    return fallback;
  }
}