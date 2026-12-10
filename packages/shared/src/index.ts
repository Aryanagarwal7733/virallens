import { z } from "zod";

export const RegisterSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
  name: z.string().trim().min(1, "Name is required").max(80),
  password: z.string().min(8, "Password must be at least 8 characters").max(128),
});

export const LoginSchema = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export const ChatQuerySchema = z.object({
  sessionId: z.string().uuid().optional(),
  question: z.string().trim().min(1, "Question cannot be empty").max(4000),
  scopedLogicalDocId: z.string().uuid().nullable().optional(),
});

export type ChunkType = "prose" | "table" | "heading";

export interface UserDTO {
  id: string;
  email: string;
  name: string;
  createdAt: string;
}

export interface DocumentBrief {
  summary: string;
  documentType: string;
  keyTopics: string[];
  entitiesOrDates: string[];
  outline: string[];
  suggestedQuestions: string[];
  stats: {
    pages: number;
    tables: number;
    chunks: number;
    words: number;
  };
}

export interface DocumentVersionDTO {
  id: string;
  logicalDocId: string;
  versionNumber: number;
  originalFilename: string;
  mimeType: string;
  byteSize: number;
  pageCount: number;
  status: "processing" | "ready" | "failed";
  isActive: boolean;
  supersededAt: string | null;
  createdAt: string;
  brief: DocumentBrief | null;
  errorMessage: string | null;
}

export interface LogicalDocumentDTO {
  id: string;
  title: string;
  normalizedName: string;
  activeVersionId: string | null;
  createdAt: string;
  updatedAt: string;
  activeVersion: DocumentVersionDTO | null;
  versions: DocumentVersionDTO[];
}

export interface Citation {
  index: number;
  chunkId: string;
  logicalDocId: string;
  versionId: string;
  documentTitle: string;
  versionNumber: number;
  pageNumber: number | null;
  sectionPath: string | null;
  chunkType: ChunkType;
  excerpt: string;
  fullContent: string;
  score: number;
  redacted?: boolean;
}

export type GroundingConfidence = "high" | "medium" | "insufficient_evidence";

export interface ChatMessageDTO {
  id: string;
  sessionId: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  grounded: boolean;
  confidence: GroundingConfidence;
  providerUsed: string;
  createdAt: string;
}

export interface ChatSessionDTO {
  id: string;
  title: string;
  scopedLogicalDocId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SystemCapabilitiesDTO {
  llmProvider: string;
  embeddingProvider: string;
  isExtractiveFallback: boolean;
}

export interface DeleteReceipt {
  deletedLogicalDocId?: string;
  deletedVersionId?: string;
  deletedVersions: number;
  deletedChunks: number;
  deletedFiles: number;
}
