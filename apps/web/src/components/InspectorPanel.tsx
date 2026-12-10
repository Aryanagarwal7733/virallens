"use client";

import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  BookOpen,
  FileSearch,
  History,
  Layers,
  Sparkles,
  Table2,
  Trash2,
} from "lucide-react";
import type { Citation, LogicalDocumentDTO } from "@virallens/shared";
import { api, type DocumentChunkPreview } from "@/lib/api";

interface InspectorPanelProps {
  tab: "evidence" | "brief";
  onChangeTab: (tab: "evidence" | "brief") => void;
  citations: Citation[];
  selectedCitationIndex: number | null;
  onSelectCitationIndex: (idx: number) => void;
  selectedDocument: LogicalDocumentDTO | null;
  onAskQuestion: (q: string) => Promise<void>;
  onDeleteVersion: (logicalDocId: string, versionId: string) => Promise<void>;
}

export function InspectorPanel({
  tab,
  onChangeTab,
  citations,
  selectedCitationIndex,
  onSelectCitationIndex,
  selectedDocument,
  onAskQuestion,
  onDeleteVersion,
}: InspectorPanelProps) {
  const [chunks, setChunks] = useState<DocumentChunkPreview[]>([]);
  const [loadingChunks, setLoadingChunks] = useState(false);
  const [showChunks, setShowChunks] = useState(false);

  useEffect(() => {
    setShowChunks(false);
    setChunks([]);
  }, [selectedDocument?.id, selectedDocument?.activeVersionId]);

  async function handleLoadChunks() {
    if (!selectedDocument) return;
    if (showChunks) {
      setShowChunks(false);
      return;
    }
    setLoadingChunks(true);
    try {
      const res = await api.getDocumentChunks(selectedDocument.id);
      setChunks(res.chunks);
      setShowChunks(true);
    } catch {
      setChunks([]);
    } finally {
      setLoadingChunks(false);
    }
  }

  return (
    <aside className="w-full lg:w-96 border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col shrink-0 max-h-[45vh] lg:max-h-none">
      {/* Tab Header */}
      <div className="flex border-b border-slate-200 px-3 pt-2.5 gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onChangeTab("evidence")}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
            tab === "evidence"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <FileSearch className="w-3.5 h-3.5" />
          Source Evidence ({citations.length})
        </button>

        <button
          type="button"
          onClick={() => onChangeTab("brief")}
          className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
            tab === "brief"
              ? "border-blue-600 text-blue-700"
              : "border-transparent text-slate-500 hover:text-slate-800"
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          Document Brief
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {tab === "evidence" ? (
          citations.length === 0 ? (
            <div className="text-center py-12 px-4">
              <FileSearch className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-xs font-medium text-slate-600">
                No source selected yet
              </p>
              <p className="text-[11px] text-slate-400 mt-1">
                Click any citation pill like [1] in an answer to inspect the
                verbatim page, section, and reconstructed table here.
              </p>
            </div>
          ) : (
            citations.map((c) => {
              const isSelected = selectedCitationIndex === c.index;
              return (
                <div
                  key={`${c.chunkId}-${c.index}`}
                  onClick={() => onSelectCitationIndex(c.index)}
                  className={`rounded-xl border p-3.5 transition-all cursor-pointer ${
                    isSelected
                      ? "border-blue-500 bg-blue-50/30 ring-2 ring-blue-500/10"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="px-1.5 py-0.5 rounded bg-blue-600 text-white text-[11px] font-bold">
                        [{c.index}]
                      </span>
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {c.documentTitle}
                      </span>
                    </div>
                    <span className="shrink-0 px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-medium">
                      v{c.versionNumber}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 mb-2.5 text-[11px] text-slate-500">
                    {c.pageNumber && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100">
                        Page {c.pageNumber}
                      </span>
                    )}
                    {c.chunkType === "table" && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 font-medium">
                        <Table2 className="w-3 h-3" />
                        Extracted Table
                      </span>
                    )}
                    {c.sectionPath && (
                      <span className="truncate max-w-[210px]">
                        § {c.sectionPath}
                      </span>
                    )}
                  </div>

                  <div
                    className={`markdown-prose text-xs rounded-lg p-2.5 border ${
                      c.redacted
                        ? "bg-rose-50 border-rose-200 text-rose-700 italic"
                        : "bg-slate-50 border-slate-200 text-slate-800"
                    }`}
                  >
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {c.fullContent}
                    </ReactMarkdown>
                  </div>
                </div>
              );
            })
          )
        ) : !selectedDocument ? (
          <div className="text-center py-12 px-4">
            <BookOpen className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-medium text-slate-600">
              Select a document on the left
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              See an automatic brief, outline, extracted tables, suggested
              questions, and version history for unfamiliar documents.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  {selectedDocument.title}
                </h3>
                {selectedDocument.activeVersion && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                    v{selectedDocument.activeVersion.versionNumber} Active
                  </span>
                )}
              </div>
              {selectedDocument.activeVersion?.brief && (
                <p className="text-xs text-blue-700 font-medium mt-1">
                  {selectedDocument.activeVersion.brief.documentType}
                </p>
              )}
            </div>

            {selectedDocument.activeVersion?.brief && (
              <>
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                    What&apos;s Inside
                  </p>
                  <p className="text-xs text-slate-700 leading-relaxed">
                    {selectedDocument.activeVersion.brief.summary}
                  </p>
                  <div className="grid grid-cols-4 gap-2 mt-3 pt-2.5 border-t border-slate-200 text-center">
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        {selectedDocument.activeVersion.brief.stats.pages}
                      </div>
                      <div className="text-[10px] text-slate-500">Pages</div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        {selectedDocument.activeVersion.brief.stats.tables}
                      </div>
                      <div className="text-[10px] text-slate-500">Tables</div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        {selectedDocument.activeVersion.brief.stats.chunks}
                      </div>
                      <div className="text-[10px] text-slate-500">Chunks</div>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        {selectedDocument.activeVersion.brief.stats.words}
                      </div>
                      <div className="text-[10px] text-slate-500">Words</div>
                    </div>
                  </div>
                </div>

                {selectedDocument.activeVersion.brief.entitiesOrDates.length >
                  0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                      Key Figures & Dates Detected
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {selectedDocument.activeVersion.brief.entitiesOrDates.map(
                        (item) => (
                          <span
                            key={item}
                            className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]"
                          >
                            {item}
                          </span>
                        )
                      )}
                    </div>
                  </div>
                )}

                {selectedDocument.activeVersion.brief.outline.length > 0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5">
                      Detected Outline
                    </p>
                    <ul className="space-y-1 text-xs text-slate-700">
                      {selectedDocument.activeVersion.brief.outline.map((h) => (
                        <li key={h} className="truncate">
                          • {h}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {selectedDocument.activeVersion.brief.suggestedQuestions.length >
                  0 && (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1.5 flex items-center gap-1">
                      <Sparkles className="w-3 h-3 text-blue-600" />
                      Suggested Questions
                    </p>
                    <div className="space-y-1.5">
                      {selectedDocument.activeVersion.brief.suggestedQuestions.map(
                        (q) => (
                          <button
                            key={q}
                            type="button"
                            onClick={() => void onAskQuestion(q)}
                            className="w-full text-left p-2.5 rounded-lg border border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-xs text-slate-700 transition-colors cursor-pointer"
                          >
                            {q}
                          </button>
                        )
                      )}
                    </div>
                  </div>
                )}

                {/* Extracted Chunks & Tables Inspector */}
                <div>
                  <button
                    type="button"
                    onClick={() => void handleLoadChunks()}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    {loadingChunks
                      ? "Loading extracted structure..."
                      : showChunks
                        ? "Hide extracted chunks & tables"
                        : "Inspect extracted chunks & tables"}
                  </button>

                  {showChunks && (
                    <div className="mt-2.5 space-y-2">
                      {chunks.map((ch) => (
                        <div
                          key={ch.id}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between text-slate-500 mb-1">
                            <span className="font-semibold uppercase">
                              #{ch.chunkIndex + 1} · {ch.chunkType}
                            </span>
                            <span>
                              {ch.pageNumber ? `Page ${ch.pageNumber}` : ""}
                            </span>
                          </div>
                          <div className="markdown-prose text-xs text-slate-800">
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>
                              {ch.content}
                            </ReactMarkdown>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Version History */}
            <div className="pt-3 border-t border-slate-200">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2 flex items-center gap-1">
                <History className="w-3 h-3" />
                Version History ({selectedDocument.versions.length})
              </p>
              <div className="space-y-1.5">
                {selectedDocument.versions.map((v) => (
                  <div
                    key={v.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border text-xs ${
                      v.isActive
                        ? "bg-emerald-50/50 border-emerald-200"
                        : "bg-slate-50 border-slate-200 text-slate-500"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-800">
                          v{v.versionNumber}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-medium ${
                            v.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : v.status === "failed"
                                ? "bg-rose-100 text-rose-700"
                                : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {v.isActive
                            ? "Active"
                            : v.status === "failed"
                              ? "Failed"
                              : "Superseded"}
                        </span>
                      </div>
                      <p className="text-[11px] truncate text-slate-500 mt-0.5">
                        {v.originalFilename}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        void onDeleteVersion(selectedDocument.id, v.id)
                      }
                      title="Permanently delete this version"
                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
