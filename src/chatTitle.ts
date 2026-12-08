import { chatTitleFromText } from "./chatStore";

const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";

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
  apiKey: string;
  model: string;
  userMessage: string;
  signal?: AbortSignal;
}): Promise<string> {
  const fallback = chatTitleFromText(params.userMessage);

  try {
    const res = await fetch(DEEPSEEK_URL, {
      method: "POST",
      signal: params.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${params.apiKey}`,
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
    const title = cleanTitle(data.choices?.[0]?.message?.content ?? "");
    return title || fallback;
  } catch {
    return fallback;
  }
}