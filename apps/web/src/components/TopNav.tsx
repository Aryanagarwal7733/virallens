"use client";

import { useState } from "react";
import { LogOut, Shield, Sparkles, Trash2 } from "lucide-react";
import type { SystemCapabilitiesDTO, UserDTO } from "@virallens/shared";

interface TopNavProps {
  user: UserDTO;
  capabilities: SystemCapabilitiesDTO | null;
  onLogout: () => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}

export function TopNav({
  user,
  capabilities,
  onLogout,
  onDeleteAccount,
}: TopNavProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const providerLabel = capabilities
    ? capabilities.isExtractiveFallback
      ? "Local Extractive Mode (no API key)"
      : `LLM: ${capabilities.llmProvider.toUpperCase()}`
    : "Connecting...";

  return (
    <header className="h-14 border-b border-slate-200 bg-white px-4 flex items-center justify-between shrink-0">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm">
          VL
        </div>
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-slate-900">
              ViralLens Docs
            </span>
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Shield className="w-3 h-3" />
              Isolated Vault
            </span>
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <div
          title={
            capabilities?.isExtractiveFallback
              ? "Running locally with hybrid BM25 + vector retrieval and deterministic extractive citations. Add GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY in .env for generative synthesis."
              : `Using ${capabilities?.llmProvider} for grounded synthesis`
          }
          className={`hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border ${
            capabilities?.isExtractiveFallback
              ? "bg-amber-50 text-amber-800 border-amber-200"
              : "bg-blue-50 text-blue-700 border-blue-200"
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          {providerLabel}
        </div>

        <div className="text-right hidden sm:block">
          <p className="text-xs font-medium text-slate-800">{user.name}</p>
          <p className="text-[11px] text-slate-500">{user.email}</p>
        </div>

        {!confirmDelete ? (
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            title="Permanently delete account & all documents"
            className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        ) : (
          <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
            <span className="text-[11px] font-medium text-rose-700">
              Delete all data?
            </span>
            <button
              type="button"
              onClick={onDeleteAccount}
              className="text-[11px] font-semibold bg-rose-600 text-white px-2 py-0.5 rounded hover:bg-rose-700 cursor-pointer"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="text-[11px] text-slate-600 px-1.5 py-0.5 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Sign out</span>
        </button>
      </div>
    </header>
  );
}
