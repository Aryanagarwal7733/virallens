"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  ChatMessageDTO,
  ChatSessionDTO,
  Citation,
  LogicalDocumentDTO,
  SystemCapabilitiesDTO,
  UserDTO,
} from "@virallens/shared";
import { AuthScreen } from "@/components/AuthScreen";
import { ChatWorkspace } from "@/components/ChatWorkspace";
import { DocumentSidebar } from "@/components/DocumentSidebar";
import { InspectorPanel } from "@/components/InspectorPanel";
import { TopNav } from "@/components/TopNav";
import { api } from "@/lib/api";

export default function HomePage() {
  const [authLoading, setAuthLoading] = useState(true);
  const [user, setUser] = useState<UserDTO | null>(null);
  const [capabilities, setCapabilities] =
    useState<SystemCapabilitiesDTO | null>(null);

  const [documents, setDocuments] = useState<LogicalDocumentDTO[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [scopedDocId, setScopedDocId] = useState<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [sessions, setSessions] = useState<ChatSessionDTO[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageDTO[]>([]);
  const [sending, setSending] = useState(false);

  const [inspectorTab, setInspectorTab] = useState<"evidence" | "brief">(
    "brief"
  );
  const [activeCitations, setActiveCitations] = useState<Citation[]>([]);
  const [selectedCitationIndex, setSelectedCitationIndex] = useState<
    number | null
  >(null);

  const refreshWorkspace = useCallback(async () => {
    const [docsRes, sessionsRes, healthRes] = await Promise.all([
      api.listDocuments(),
      api.listSessions(),
      api.health().catch(() => null),
    ]);
    setDocuments(docsRes.documents);
    setSessions(sessionsRes.sessions);
    if (healthRes) setCapabilities(healthRes.capabilities);
    if (docsRes.documents.length > 0 && !selectedDocId) {
      setSelectedDocId(docsRes.documents[0].id);
    }
  }, [selectedDocId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const me = await api.me();
        if (!active) return;
        setUser(me.user);
        await refreshWorkspace();
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [refreshWorkspace]);

  async function handleAuthenticated(nextUser: UserDTO) {
    setUser(nextUser);
    setSelectedDocId(null);
    setScopedDocId(null);
    setActiveSessionId(null);
    setMessages([]);
    setActiveCitations([]);
    await refreshWorkspace();
  }

  async function handleLogout() {
    await api.logout();
    setUser(null);
    setDocuments([]);
    setSessions([]);
    setMessages([]);
    setActiveCitations([]);
  }

  async function handleDeleteAccount() {
    await api.deleteAccount();
    setUser(null);
    setDocuments([]);
    setSessions([]);
    setMessages([]);
    setActiveCitations([]);
  }

  async function handleUpload(file: File, targetLogicalDocId?: string) {
    setUploading(true);
    setUploadError(null);
    try {
      const res = await api.uploadDocument(file, targetLogicalDocId);
      await refreshWorkspace();
      setSelectedDocId(res.document.id);
      setInspectorTab("brief");
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : "Failed to upload document"
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleDeleteDoc(docId: string) {
    await api.deleteDocument(docId);
    if (selectedDocId === docId) setSelectedDocId(null);
    if (scopedDocId === docId) setScopedDocId(null);
    await refreshWorkspace();
    if (activeSessionId) {
      const msgs = await api.getSessionMessages(activeSessionId);
      setMessages(msgs.messages);
    }
  }

  async function handleDeleteVersion(logicalDocId: string, versionId: string) {
    await api.deleteDocumentVersion(logicalDocId, versionId);
    await refreshWorkspace();
  }

  async function handleSelectSession(sessionId: string) {
    const res = await api.getSessionMessages(sessionId);
    setActiveSessionId(sessionId);
    setMessages(res.messages);
    setScopedDocId(res.session.scopedLogicalDocId);
    const lastCited = [...res.messages]
      .reverse()
      .find((m) => m.citations.length > 0);
    if (lastCited) {
      setActiveCitations(lastCited.citations);
      setSelectedCitationIndex(lastCited.citations[0]?.index ?? null);
    } else {
      setActiveCitations([]);
      setSelectedCitationIndex(null);
    }
  }

  async function handleDeleteSession(sessionId: string) {
    await api.deleteSession(sessionId);
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setMessages([]);
      setActiveCitations([]);
    }
    await refreshWorkspace();
  }

  async function handleSendQuestion(question: string) {
    setSending(true);
    try {
      const res = await api.ask({
        sessionId: activeSessionId ?? undefined,
        question,
        scopedLogicalDocId: scopedDocId,
      });
      setActiveSessionId(res.session.id);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (res.assistantMessage.citations.length > 0) {
        setActiveCitations(res.assistantMessage.citations);
        setSelectedCitationIndex(res.assistantMessage.citations[0].index);
        setInspectorTab("evidence");
      }
      const sessionsRes = await api.listSessions();
      setSessions(sessionsRes.sessions);
    } catch (err) {
      const errorMsg: ChatMessageDTO = {
        id: `err-${Date.now()}`,
        sessionId: activeSessionId || "temp",
        role: "assistant",
        content: `Error: ${err instanceof Error ? err.message : "Failed to get answer"}`,
        citations: [],
        grounded: false,
        confidence: "insufficient_evidence",
        providerUsed: "error",
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, errorMsg]);
    } finally {
      setSending(false);
    }
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-500">
        Loading ViralLens Docs...
      </div>
    );
  }

  if (!user) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  const selectedDocument =
    documents.find((d) => d.id === selectedDocId) || null;

  return (
    <div className="h-screen flex flex-col overflow-hidden">
      <TopNav
        user={user}
        capabilities={capabilities}
        onLogout={handleLogout}
        onDeleteAccount={handleDeleteAccount}
      />

      <div className="flex-1 flex flex-col lg:flex-row min-h-0 overflow-hidden">
        <DocumentSidebar
          documents={documents}
          selectedDocId={selectedDocId}
          scopedDocId={scopedDocId}
          uploading={uploading}
          uploadError={uploadError}
          onUpload={handleUpload}
          onSelectDoc={(docId) => {
            setSelectedDocId(docId);
            setInspectorTab("brief");
          }}
          onToggleScopeDoc={(docId) => {
            setScopedDocId((prev) => (prev === docId ? null : docId));
          }}
          onDeleteDoc={handleDeleteDoc}
        />

        <ChatWorkspace
          documents={documents}
          sessions={sessions}
          activeSessionId={activeSessionId}
          messages={messages}
          scopedDocId={scopedDocId}
          sending={sending}
          onSendQuestion={handleSendQuestion}
          onSelectSession={handleSelectSession}
          onNewChat={() => {
            setActiveSessionId(null);
            setMessages([]);
            setActiveCitations([]);
            setSelectedCitationIndex(null);
          }}
          onDeleteSession={handleDeleteSession}
          onClearScope={() => setScopedDocId(null)}
          onSelectCitation={(citations, index) => {
            setActiveCitations(citations);
            setSelectedCitationIndex(index);
            setInspectorTab("evidence");
          }}
        />

        <InspectorPanel
          tab={inspectorTab}
          onChangeTab={setInspectorTab}
          citations={activeCitations}
          selectedCitationIndex={selectedCitationIndex}
          onSelectCitationIndex={setSelectedCitationIndex}
          selectedDocument={selectedDocument}
          onAskQuestion={handleSendQuestion}
          onDeleteVersion={handleDeleteVersion}
        />
      </div>
    </div>
  );
}
