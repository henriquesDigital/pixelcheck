import type { AuditOptions, LoadedPage, ParsedDocument } from '../types.js';

export interface LocalAssetInfo {
  exists: boolean;
  byteLength?: number;
  resolvedPath?: string;
}

export interface RemoteProbeInfo {
  ok: boolean;
  status?: number;
  contentType?: string;
  contentLength?: number;
  error?: string;
}

export interface RuleContext {
  page: LoadedPage;
  doc: ParsedDocument;
  options: AuditOptions;
  checkLocalAsset(ref: string): Promise<LocalAssetInfo>;
  probeRemoteUrl(url: string): Promise<RemoteProbeInfo>;
}

export function isHttpUrl(value: string): boolean {
  return /^https?:\/\//i.test(value.trim());
}

export function truncateEvidence(text: string, max = 120): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= max) return normalized;
  return `${normalized.slice(0, max - 3)}...`;
}
