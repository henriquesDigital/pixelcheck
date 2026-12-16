export type CategoryId =
  | 'pixels'
  | 'conversion'
  | 'social'
  | 'performance'
  | 'seo-security';

export type Severity = 'error' | 'warn' | 'info' | 'pass';

export type Grade = 'A' | 'B' | 'C' | 'D' | 'F';

export type ReportFormat = 'terminal' | 'md' | 'json' | 'sarif' | 'html';

export type FailOnLevel = 'error' | 'warn' | 'none';

export interface Finding {
  ruleId: string;
  category: CategoryId;
  severity: Severity;
  title: string;
  message: string;
  fix: string;
  file?: string;
  line?: number;
  evidence?: string;
}

export interface DetectedPixel {
  platform:
    | 'meta-pixel'
    | 'ga4'
    | 'gtm'
    | 'google-ads'
    | 'tiktok'
    | 'linkedin'
    | 'clarity'
    | 'hotjar'
    | 'pinterest';
  id: string;
  line?: number;
  isPlaceholder: boolean;
  duplicateCount: number;
}

export interface LoadedPage {
  sourceType: 'local' | 'remote';
  target: string;
  file: string;
  baseDir?: string;
  url?: string;
  html: string;
  byteLength: number;
  statusCode?: number;
  responseTimeMs?: number;
  headers?: Record<string, string>;
}

export interface ParsedMeta {
  name?: string;
  property?: string;
  httpEquiv?: string;
  content?: string;
  charset?: string;
  line: number;
}

export interface ParsedLink {
  rel?: string;
  href?: string;
  type?: string;
  line: number;
}

export interface ParsedAnchor {
  href?: string;
  target?: string;
  rel?: string;
  text: string;
  hasClickHandler: boolean;
  hasDataToggle: boolean;
  line: number;
}

export interface ParsedImage {
  src?: string;
  alt?: string;
  width?: string;
  height?: string;
  loading?: string;
  line: number;
}

export interface ParsedHeading {
  level: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
  line: number;
}

export interface ParsedScript {
  src?: string;
  type?: string;
  async: boolean;
  defer: boolean;
  inHead: boolean;
  inline: string;
  line: number;
}

export interface ParsedForm {
  action?: string;
  method?: string;
  hiddenInputNames: string[];
  hasSubmitHandler: boolean;
  line: number;
}

export interface ParsedDocument {
  htmlLang?: string;
  title?: string;
  titleLine?: number;
  metas: ParsedMeta[];
  links: ParsedLink[];
  anchors: ParsedAnchor[];
  images: ParsedImage[];
  headings: ParsedHeading[];
  scripts: ParsedScript[];
  noscripts: Array<{ content: string; line: number }>;
  forms: ParsedForm[];
}

export interface CategoryScore {
  category: CategoryId;
  label: string;
  weight: number;
  score: number;
  counts: Record<Severity, number>;
}

export interface PageAuditResult {
  file: string;
  url?: string;
  score: number;
  grade: Grade;
  detectedPixels: DetectedPixel[];
  categories: CategoryScore[];
  findings: Finding[];
}

export interface AuditReport {
  tool: 'pixelcheck';
  version: string;
  target: string;
  sourceType: 'local' | 'remote';
  timestamp: string;
  durationMs: number;
  score: number;
  grade: Grade;
  summary: Record<Severity, number>;
  pages: PageAuditResult[];
}

export interface AuditOptions {
  checkLinks?: boolean;
  timeoutMs?: number;
  ignore?: string[];
  only?: CategoryId[];
  maxPages?: number;
}

export interface FormatOptions {
  color?: boolean;
}
