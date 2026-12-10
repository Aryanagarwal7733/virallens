"use client";

import { useState } from "react";
import { ShieldCheck, FileSearch, GitCompare, Trash2, Lock } from "lucide-react";
import type { UserDTO } from "@virallens/shared";
import { api } from "@/lib/api";

interface AuthScreenProps {
  onAuthenticated: (user: UserDTO) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res =
        mode === "register"
          ? await api.register({ email, name, password })
          : await api.login({ email, password });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Value Proposition */}
      <div className="lg:w-1/2 bg-slate-900 text-white p-8 lg:p-16 flex flex-col justify-between">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/15 border border-blue-400/30 text-blue-200 text-xs font-medium mb-8">
            <Lock className="w-3.5 h-3.5" />
            Private Retrieval-Augmented Document Workspace
          </div>
          <h1 className="text-3xl lg:text-4xl font-semibold tracking-tight text-white mb-4">
            ViralLens Docs
          </h1>
          <p className="text-slate-300 text-base lg:text-lg leading-relaxed max-w-lg">
            Ask plain-language questions across contracts, policies, manuals, and
            table-heavy PDFs—with verifiable citations and strict privacy.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 my-10">
          <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/80">
            <ShieldCheck className="w-5 h-5 text-emerald-400 mb-2" />
            <h3 className="text-sm font-semibold text-white">
              Abstains Instead of Guessing
            </h3>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Every claim links to its exact page, section, and verbatim excerpt.
              Missing facts return no answer rather than a hallucination.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/80">
            <GitCompare className="w-5 h-5 text-amber-400 mb-2" />
            <h3 className="text-sm font-semibold text-white">
              Version-Safe Indexing
            </h3>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Upload a newer version and older versions are immediately superseded
              and purged from search results.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/80">
            <FileSearch className="w-5 h-5 text-sky-400 mb-2" />
            <h3 className="text-sm font-semibold text-white">
              Table-Aware PDF Parsing
            </h3>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Reconstructs multi-column PDF tables into structured Markdown and
              summarizes unfamiliar files automatically.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-slate-800/70 border border-slate-700/80">
            <Trash2 className="w-5 h-5 text-rose-400 mb-2" />
            <h3 className="text-sm font-semibold text-white">
              Verified Hard Deletion
            </h3>
            <p className="text-xs text-slate-300 mt-1 leading-relaxed">
              Deleting a file erases its chunks, FTS index rows, vectors, stored
              citations, and raw file from disk.
            </p>
          </div>
        </div>

        <p className="text-xs text-slate-400">
          Each account has an isolated document vault. Nobody else can access your
          files or retrieval index.
        </p>
      </div>

      {/* Right Auth Form */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-sm p-8">
          <div className="flex rounded-lg bg-slate-100 p-1 mb-6">
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                mode === "register"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Create account
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                mode === "login"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Sign in
            </button>
          </div>

          <h2 className="text-xl font-semibold text-slate-900 mb-1">
            {mode === "register"
              ? "Start your private document vault"
              : "Welcome back"}
          </h2>
          <p className="text-sm text-slate-500 mb-6">
            {mode === "register"
              ? "Sign up to upload documents and chat with grounded sources."
              : "Sign in to access your private documents and chats."}
          </p>

          {error && (
            <div className="mb-4 rounded-lg bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-sm text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === "register" && (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Full name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Alex Rivera"
                  className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Email address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alex@company.com"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Password {mode === "register" ? "(min 8 characters)" : ""}
              </label>
              <input
                type="password"
                required
                minLength={mode === "register" ? 8 : 1}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white font-medium text-sm py-2.5 transition-colors cursor-pointer"
            >
              {loading
                ? "Please wait..."
                : mode === "register"
                  ? "Create Private Vault"
                  : "Sign In"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
