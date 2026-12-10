"use client";

import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  Send,
  Plus,
  MessageSquare,
  ShieldCheck,
  ShieldAlert,
  Filter,
  X,
  Trash2,
} from "lucide-react";
import type {
  ChatMessageDTO,
  ChatSessionDTO,
  Citation,
  LogicalDocumentDTO,
} from "@virallens/shared";

interface ChatWorkspaceProps {
  documents: LogicalDocumentDTO[];
  sessions: ChatSessionDTO[];
  activeSessionId: string | null;
  messages: ChatMessageDTO[];
  scopedDocId: string | null;
  sending: boolean;
  onSendQuestion: (question: string) => Promise<void>;
  onSelectSession: (sessionId: string) => Promise<void>;
  onNewChat: () => void;
  onDeleteSession: (sessionId: string) => Promise<void>;
  onClearScope: () => void;
  onSelectCitation: (citations: Citation[], index: number) => void;
}

function preprocessCitations(content: string): string {
  return content.replace(/\[(\d+)\](?!\()/g, "[cite:$1](#cite-$1)");
}

export function ChatWorkspace({
  documents,
  sessions,
  activeSessionId,
  messages,
  scopedDocId,
  sending,
  onSendQuestion,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  onClearScope,
  onSelectCitation,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, sending]);

  const scopedDoc = scopedDocId
    ? documents.find((d) => d.id === scopedDocId)
    : null;

  const readyDocsCount = documents.filter(
    (d) => d.activeVersion?.status === "ready"
  ).length;

  const starterQuestions = documents
    .flatMap((d) => d.activeVersion?.brief?.suggestedQuestions || [])
    .slice(0, 4);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const q = input.trim();
    if (!q || sending) return;
    setInput("");
    await onSendQuestion(q);
  }

  return (
    <main className="flex-1 flex flex-col min-w-0 bg-slate-50">
      {/* Chat Session & Scope Header */}
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={onNewChat}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            New Chat
          </button>

          {sessions.slice(0, 5).map((s) => (
            <div
              key={s.id}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs shrink-0 ${
                activeSessionId === s.id
                  ? "bg-blue-50 border-blue-200 text-blue-800 font-medium"
                  : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
              }`}
            >
              <button
                type="button"
                onClick={() => void onSelectSession(s.id)}
                className="inline-flex items-center gap-1 max-w-[140px] truncate cursor-pointer"
              >
                <MessageSquare className="w-3 h-3 shrink-0" />
                <span className="truncate">{s.title}</span>
              </button>
              <button
                type="button"
                onClick={() => void onDeleteSession(s.id)}
                title="Delete chat"
                className="text-slate-400 hover:text-rose-600 ml-0.5 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>

        {/* Active Scope Indicator */}
        <div className="flex items-center gap-1.5">
          {scopedDoc ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 text-xs font-medium">
              <Filter className="w-3 h-3" />
              Scoped: {scopedDoc.title}
              {scopedDoc.activeVersion
                ? ` (v${scopedDoc.activeVersion.versionNumber})`
                : ""}
              <button
                type="button"
                onClick={onClearScope}
                className="hover:text-blue-950 cursor-pointer"
                title="Search all active documents"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
          ) : (
            <span className="text-xs text-slate-500">
              Searching across{" "}
              <strong className="text-slate-700">
                {readyDocsCount} active doc{readyDocsCount === 1 ? "" : "s"}
              </strong>
            </span>
          )}
        </div>
      </div>

      {/* Message Feed */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
        {messages.length === 0 ? (
          <div className="max-w-2xl mx-auto mt-8 text-center">
            <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center mx-auto mb-4">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900">
              Ask questions grounded in your documents
            </h2>
            <p className="text-sm text-slate-500 mt-1.5 max-w-lg mx-auto">
              Every answer cites exact document versions, pages, sections, and
              tables. If your documents don&apos;t support an answer, ViralLens
              tells you instead of guessing.
            </p>

            {starterQuestions.length > 0 && (
              <div className="mt-6 text-left">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2.5 text-center">
                  Suggested questions from your uploaded files
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {starterQuestions.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void onSendQuestion(q)}
                      className="text-left p-3 rounded-xl bg-white border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-xs text-slate-700 transition-colors cursor-pointer"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          messages.map((msg) => {
            if (msg.role === "user") {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-2xl rounded-2xl rounded-tr-sm bg-slate-900 text-white px-4 py-3 text-sm leading-relaxed shadow-xs">
                    {msg.content}
                  </div>
                </div>
              );
            }

            return (
              <div key={msg.id} className="flex justify-start">
                <div className="max-w-3xl w-full rounded-2xl rounded-tl-sm bg-white border border-slate-200 p-4 sm:p-5 shadow-xs">
                  {/* Grounding Status Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3 pb-2.5 border-b border-slate-100">
                    {msg.grounded ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Grounded Answer ·{" "}
                        {msg.confidence === "high"
                          ? "High confidence"
                          : "Medium confidence"}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        Insufficient Evidence — Abstained
                      </span>
                    )}

                    <span className="text-[11px] text-slate-400">
                      {msg.providerUsed === "extractive"
                        ? "Local Extractive Mode"
                        : `Model: ${msg.providerUsed}`}
                    </span>
                  </div>

                  {/* Markdown Body with clickable [n] citation pills */}
                  <div className="markdown-prose text-sm text-slate-800">
                    <ReactMarkdown
                      remarkPlugins={[remarkGfm]}
                      components={{
                        a: ({ href, children }) => {
                          if (href && href.startsWith("#cite-")) {
                            const num = Number(href.replace("#cite-", ""));
                            return (
                              <button
                                type="button"
                                onClick={() =>
                                  onSelectCitation(msg.citations, num)
                                }
                                title="Inspect source evidence"
                                className="inline-flex items-center px-1.5 py-0.5 mx-0.5 text-[11px] font-semibold rounded bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer align-baseline"
                              >
                                [{num}]
                              </button>
                            );
                          }
                          return (
                            <a
                              href={href}
                              target="_blank"
                              rel="noreferrer"
                              className="text-blue-600 underline"
                            >
                              {children}
                            </a>
                          );
                        },
                      }}
                    >
                      {preprocessCitations(msg.content)}
                    </ReactMarkdown>
                  </div>

                  {/* Quick Source Pills Footer */}
                  {msg.citations.length > 0 && (
                    <div className="mt-4 pt-3 border-t border-slate-100 flex flex-wrap gap-1.5">
                      {msg.citations.map((c) => (
                        <button
                          key={c.chunkId + "-" + c.index}
                          type="button"
                          onClick={() =>
                            onSelectCitation(msg.citations, c.index)
                          }
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 hover:text-blue-800 text-xs text-slate-700 transition-colors cursor-pointer"
                        >
                          <span className="font-semibold text-blue-700">
                            [{c.index}]
                          </span>
                          <span className="truncate max-w-[180px]">
                            {c.documentTitle}
                          </span>
                          <span className="text-slate-400">
                            v{c.versionNumber}
                            {c.pageNumber ? ` · p.${c.pageNumber}` : ""}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {sending && (
          <div className="flex justify-start">
            <div className="rounded-2xl bg-white border border-slate-200 px-4 py-3 text-xs text-slate-500 animate-pulse">
              Searching active documents & verifying citations...
            </div>
          </div>
        )}
      </div>

      {/* Input Bar */}
      <form
        onSubmit={handleSubmit}
        className="p-3 sm:p-4 bg-white border-t border-slate-200 shrink-0"
      >
        <div className="max-w-4xl mx-auto flex items-center gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              readyDocsCount === 0
                ? "Upload a document on the left first..."
                : scopedDoc
                  ? `Ask a question about "${scopedDoc.title}"...`
                  : "Ask a question across your active documents..."
            }
            disabled={sending}
            className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 disabled:bg-slate-50"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Ask</span>
          </button>
        </div>
      </form>
    </main>
  );
}
