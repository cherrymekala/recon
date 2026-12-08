import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Check, Handbook, Radar } from "./types";

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json" } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  return res.json();
}

// Checks arrive from people's own AI tools via MCP, so poll for new ones.
export const useChecks = () => useQuery({ queryKey: ["checks"], queryFn: () => api<Check[]>("/api/checks"), refetchInterval: 3000 });
export const useRadar = () => useQuery({ queryKey: ["radar"], queryFn: () => api<Radar>("/api/radar"), refetchInterval: 3000 });
export const useHandbook = () => useQuery({ queryKey: ["handbook"], queryFn: () => api<Handbook>("/api/handbook"), staleTime: Infinity });

export function useAsk() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { checkId?: string; text: string }) =>
      v.checkId
        ? api<Check>(`/api/checks/${v.checkId}/reply`, { method: "POST", body: JSON.stringify({ message: v.text }) })
        : api<Check>("/api/check", { method: "POST", body: JSON.stringify({ question: v.text, user: "console" }) }),
    onSuccess: (c) => {
      qc.setQueryData<Check[]>(["checks"], (old = []) => [c, ...old.filter((x) => x.id !== c.id)]);
      qc.invalidateQueries({ queryKey: ["radar"] });
    },
  });
}
