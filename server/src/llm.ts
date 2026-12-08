// The model behind the harness. The harness never trusts it with decisions:
// it only reads language (intent, evidence) and writes language (the reply).
import { GoogleAuth } from "google-auth-library";

export interface LLM {
  name: string;
  /** Returns JSON matching `schema` (an OpenAPI-style schema). */
  json<T>(system: string, user: string, schema: object): Promise<T>;
  text(system: string, user: string): Promise<string>;
}

export class GeminiVertex implements LLM {
  name: string;
  private auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  constructor(
    private project = process.env.GCP_PROJECT ?? "",
    private model = process.env.RECON_MODEL ?? "gemini-3.8-flash",
    private location = process.env.GEMINI_LOCATION ?? "global",
    private timeoutMs = Number(process.env.RECON_LLM_TIMEOUT_MS ?? 25_000),
  ) {
    if (!project) throw new Error("Set GCP_PROJECT to a Google Cloud project with Vertex AI enabled");
    this.name = model;
  }

  private async call(system: string, user: string, generationConfig: object): Promise<string> {
    const host = this.location === "global" ? "aiplatform.googleapis.com" : `${this.location}-aiplatform.googleapis.com`;
    const url = `https://${host}/v1/projects/${this.project}/locations/${this.location}/publishers/google/models/${this.model}:generateContent`;
    const token = await this.auth.getAccessToken();
    // Trial-quota Vertex sometimes stalls for minutes; a fresh request is usually fast.
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, {
        signal: AbortSignal.timeout(this.timeoutMs),
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: user }] }],
          generationConfig: { temperature: 0, ...generationConfig },
        }),
        });
      } catch (e) {
        if ((e as Error).name === "TimeoutError" && attempt < 2) continue;
        throw e;
      }
      if (res.status === 429 && attempt < 3) {
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const body = (await res.json()) as any;
      return (body.candidates?.[0]?.content?.parts ?? []).map((p: any) => p.text ?? "").join("");
    }
  }

  async json<T>(system: string, user: string, schema: object): Promise<T> {
    return JSON.parse(await this.call(system, user, { responseMimeType: "application/json", responseSchema: schema, thinkingConfig: { thinkingLevel: "low" } })) as T;
  }

  text(system: string, user: string): Promise<string> {
    return this.call(system, user, {});
  }
}

/** Scripted model for tests: answers each call from a queue or a function. */
export class ScriptedLLM implements LLM {
  name = "scripted";
  calls: { system: string; user: string }[] = [];
  constructor(private respond: (system: string, user: string, n: number) => unknown) {}
  async json<T>(system: string, user: string): Promise<T> {
    this.calls.push({ system, user });
    const r = this.respond(system, user, this.calls.length - 1);
    if (r instanceof Error) throw r;
    return r as T;
  }
  async text(system: string, user: string): Promise<string> {
    return String(await this.json(system, user));
  }
}
