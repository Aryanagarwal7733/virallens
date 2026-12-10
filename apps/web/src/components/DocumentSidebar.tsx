"use client";

import { useRef, useState } from "react";
import {
  FileText,
  Upload,
  Trash2,
  RefreshCw,
  Filter,
  Table2,
  Info,
  AlertCircle,
} from "lucide-react";
import type { LogicalDocumentDTO } from "@virallens/shared";

interface DocumentSidebarProps {
  documents: LogicalDocumentDTO[];
  selectedDocId: string | null;
  scopedDocId: string | null;
  uploading: boolean;
  uploadError: string | null;
  onUpload: (file: File, targetLogicalDocId?: string) => Promise<void>;
  onSelectDoc: (docId: string) => void;
  onToggleScopeDoc: (docId: string) => void;
  onDeleteDoc: (docId: string) => Promise<void>;
}

export function DocumentSidebar({
  documents,
  selectedDocId,
  scopedDocId,
  uploading,
  uploadError,
  onUpload,
  onSelectDoc,
  onToggleScopeDoc,
  onDeleteDoc,
}: DocumentSidebarProps) {
  const newFileInputRef = useRef<HTMLInputElement>(null);
  const versionInputRef = useRef<HTMLInputElement>(null);
  const [versionTargetId, setVersionTargetId] = useState<string | undefined>(
    undefined
  );
  const [dragOver, setDragOver] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  async function handleFiles(files: FileList | null, targetId?: string) {
    if (!files || files.length === 0) return;
    for (const file of Array.from(files)) {
      await onUpload(file, targetId);
    }
  }

  return (
    <aside className="w-full lg:w-80 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white flex flex-col shrink-0 max-h-[42vh] lg:max-h-none">
      <div className="p-3.5 border-b border-slate-200">
        <div className="flex items-center justify-between mb-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            Your Documents ({documents.length})
          </h2>
        </div>

        {/* Upload Dropzone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            void handleFiles(e.dataTransfer.files);
          }}
          onClick={() => newFileInputRef.current?.click()}
          className={`rounded-xl border-2 border-dashed p-3.5 text-center transition-colors cursor-pointer ${
            dragOver
              ? "border-blue-500 bg-blue-50/70"
              : "border-slate-200 hover:border-blue-400 hover:bg-slate-50"
          }`}
        >
          <Upload className="w-5 h-5 text-blue-600 mx-auto mb-1.5" />
          <p className="text-xs font-medium text-slate-800">
            {uploading ? "Parsing & indexing..." : "Upload documents"}
          </p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            PDF (tables supported), DOCX, CSV, MD, TXT
          </p>
          <input
            ref={newFileInputRef}
            type="file"
            multiple
            accept=".pdf,.docx,.csv,.md,.markdown,.txt"
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />
          <input
            ref={versionInputRef}
            type="file"
            accept=".pdf,.docx,.csv,.md,.markdown,.txt"
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files, versionTargetId);
              setVersionTargetId(undefined);
              e.target.value = "";
            }}
          />
        </div>

        {uploadError && (
          <div className="mt-2.5 rounded-lg bg-rose-50 border border-rose-200 px-2.5 py-2 text-xs text-rose-700 flex items-start gap-1.5">
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{uploadError}</span>
          </div>
        )}
      </div>

      {/* Document List */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {documents.length === 0 ? (
          <div className="text-center py-8 px-4">
            <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            <p className="text-xs font-medium text-slate-600">
              No documents uploaded yet
            </p>
            <p className="text-[11px] text-slate-400 mt-1">
              Upload contracts, policies, reports, or manuals. Same-name uploads
              automatically create a new active version.
            </p>
          </div>
        ) : (
          documents.map((doc) => {
            const active = doc.activeVersion;
            const isSelected = selectedDocId === doc.id;
            const isScoped = scopedDocId === doc.id;
            const isConfirmingDelete = confirmDeleteId === doc.id;

            return (
              <div
                key={doc.id}
                onClick={() => onSelectDoc(doc.id)}
                className={`rounded-xl border p-3 transition-all cursor-pointer ${
                  isSelected
                    ? "border-blue-500 bg-blue-50/40 shadow-xs"
                    : "border-slate-200 bg-white hover:border-slate-300"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-semibold text-slate-900 truncate">
                        {doc.title}
                      </span>
                      {active && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-100 text-emerald-800">
                          v{active.versionNumber}
                        </span>
                      )}
                    </div>
                    {active?.brief && (
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {active.brief.documentType}
                      </p>
                    )}
                  </div>
                </div>

                {active?.brief && (
                  <div className="flex items-center gap-2.5 mt-2 text-[11px] text-slate-500">
                    <span>{active.pageCount} pg</span>
                    {active.brief.stats.tables > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-blue-700 font-medium">
                        <Table2 className="w-3 h-3" />
                        {active.brief.stats.tables} table
                        {active.brief.stats.tables === 1 ? "" : "s"}
                      </span>
                    )}
                    <span>{doc.versions.length} ver</span>
                  </div>
                )}

                {!active && (
                  <p className="text-[11px] text-amber-700 mt-1.5">
                    No active version (all active versions removed or failed)
                  </p>
                )}

                {/* Action bar */}
                <div
                  className="flex items-center justify-between gap-1 mt-2.5 pt-2 border-t border-slate-100"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleScopeDoc(doc.id)}
                      title={
                        isScoped
                          ? "Clear chat filter"
                          : "Filter chat to only search this document"
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${
                        isScoped
                          ? "bg-blue-600 text-white"
                          : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                      }`}
                    >
                      <Filter className="w-3 h-3" />
                      {isScoped ? "Scoped" : "Focus"}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setVersionTargetId(doc.id);
                        versionInputRef.current?.click();
                      }}
                      title="Upload a newer version (supersedes current)"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      New ver
                    </button>

                    <button
                      type="button"
                      onClick={() => onSelectDoc(doc.id)}
                      title="Inspect brief, outline, and extracted tables"
                      className="p-1 rounded text-slate-500 hover:text-blue-700 hover:bg-blue-50 cursor-pointer"
                    >
                      <Info className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {!isConfirmingDelete ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(doc.id)}
                      title="Permanently delete document and all versions"
                      className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          void onDeleteDoc(doc.id);
                        }}
                        className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[10px] font-semibold hover:bg-rose-700 cursor-pointer"
                      >
                        Purge
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-1 py-0.5 text-[10px] text-slate-500 hover:text-slate-800 cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
