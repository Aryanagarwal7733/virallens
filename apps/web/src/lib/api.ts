import type {
  ChatMessageDTO,
  ChatSessionDTO,
  DeleteReceipt,
  LogicalDocumentDTO,
  SystemCapabilitiesDTO,
  UserDTO,
} from "@virallens/shared";

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body instanceof FormData
        ? {}
        : { "Content-Type": "application/json" }),
      ...(init?.headers || {}),
    },
  });

  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export interface DocumentChunkPreview {
  id: string;
  chunkIndex: number;
  chunkType: string;
  pageNumber: number | null;
  sectionPath: string | null;
  content: string;
  tokenCount: number;
}

export const api = {
  health: () =>
    apiFetch<{ ok: boolean; capabilities: SystemCapabilitiesDTO }>("/api/health"),

  me: () => apiFetch<{ user: UserDTO }>("/api/auth/me"),

  register: (body: { email: string; name: string; password: string }) =>
    apiFetch<{ user: UserDTO }>("/api/auth/register", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  login: (body: { email: string; password: string }) =>
    apiFetch<{ user: UserDTO }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  logout: () =>
    apiFetch<{ ok: boolean }>("/api/auth/logout", { method: "POST" }),

  deleteAccount: () =>
    apiFetch<{ ok: boolean }>("/api/auth/account", { method: "DELETE" }),

  listDocuments: () =>
    apiFetch<{ documents: LogicalDocumentDTO[] }>("/api/documents"),

  uploadDocument: (file: File, targetLogicalDocId?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (targetLogicalDocId) {
      form.append("targetLogicalDocId", targetLogicalDocId);
    }
    return apiFetch<{ document: LogicalDocumentDTO }>("/api/documents/upload", {
      method: "POST",
      body: form,
    });
  },

  getDocumentChunks: (logicalDocId: string) =>
    apiFetch<{
      versionId: string;
      versionNumber: number;
      chunks: DocumentChunkPreview[];
    }>(`/api/documents/${logicalDocId}/chunks`),

  deleteDocument: (logicalDocId: string) =>
    apiFetch<{ receipt: DeleteReceipt }>(`/api/documents/${logicalDocId}`, {
      method: "DELETE",
    }),

  deleteDocumentVersion: (logicalDocId: string, versionId: string) =>
    apiFetch<{ receipt: DeleteReceipt }>(
      `/api/documents/${logicalDocId}/versions/${versionId}`,
      { method: "DELETE" }
    ),

  listSessions: () =>
    apiFetch<{ sessions: ChatSessionDTO[] }>("/api/chat/sessions"),

  createSession: (scopedLogicalDocId?: string | null) =>
    apiFetch<{ session: ChatSessionDTO }>("/api/chat/sessions", {
      method: "POST",
      body: JSON.stringify({ scopedLogicalDocId: scopedLogicalDocId ?? null }),
    }),

  getSessionMessages: (sessionId: string) =>
    apiFetch<{ session: ChatSessionDTO; messages: ChatMessageDTO[] }>(
      `/api/chat/sessions/${sessionId}/messages`
    ),

  deleteSession: (sessionId: string) =>
    apiFetch<{ ok: boolean }>(`/api/chat/sessions/${sessionId}`, {
      method: "DELETE",
    }),

  ask: (body: {
    sessionId?: string;
    question: string;
    scopedLogicalDocId?: string | null;
  }) =>
    apiFetch<{
      session: ChatSessionDTO;
      userMessage: ChatMessageDTO;
      assistantMessage: ChatMessageDTO;
    }>("/api/chat/ask", {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
