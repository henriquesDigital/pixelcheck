import fs from 'node:fs/promises';
import path from 'node:path';
import type { LoadedPage } from '../types.js';
import type { LocalAssetInfo } from '../rules/context.js';

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.nuxt',
  '.svelte-kit',
  '.cache',
  'vendor',
  '.superpowers',
]);

async function collectHtmlFiles(dir: string, baseDir: string, out: string[]): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!IGNORED_DIRS.has(entry.name)) {
        await collectHtmlFiles(path.join(dir, entry.name), baseDir, out);
      }
    } else if (entry.isFile() && /\.(html|htm)$/i.test(entry.name)) {
      const fullPath = path.join(dir, entry.name);
      const rel = path.relative(baseDir, fullPath).split(path.sep).join('/');
      out.push(rel);
    }
  }
}

export async function loadLocalTarget(targetPath: string, maxPages = 20): Promise<LoadedPage[]> {
  const resolved = path.resolve(targetPath);
  let stat;
  try {
    stat = await fs.stat(resolved);
  } catch {
    throw new Error(`Target path does not exist: ${targetPath}`);
  }

  if (stat.isFile()) {
    const html = await fs.readFile(resolved, 'utf8');
    return [
      {
        sourceType: 'local',
        target: targetPath,
        file: path.basename(resolved),
        baseDir: path.dirname(resolved),
        html,
        byteLength: Buffer.byteLength(html, 'utf8'),
      },
    ];
  }

  if (!stat.isDirectory()) {
    throw new Error(`Target is neither a file nor a directory: ${targetPath}`);
  }

  const relFiles: string[] = [];
  await collectHtmlFiles(resolved, resolved, relFiles);

  if (relFiles.length === 0) {
    throw new Error(`No HTML files found in directory: ${targetPath}`);
  }

  relFiles.sort((a, b) => {
    const aIsRootIndex = a.toLowerCase() === 'index.html';
    const bIsRootIndex = b.toLowerCase() === 'index.html';
    if (aIsRootIndex !== bIsRootIndex) return aIsRootIndex ? -1 : 1;

    const aDepth = a.split('/').length;
    const bDepth = b.split('/').length;
    if (aDepth !== bDepth) return aDepth - bDepth;

    return a.localeCompare(b);
  });

  const limited = relFiles.slice(0, Math.max(1, maxPages));
  const pages: LoadedPage[] = [];

  for (const rel of limited) {
    const fullPath = path.join(resolved, ...rel.split('/'));
    const html = await fs.readFile(fullPath, 'utf8');
    pages.push({
      sourceType: 'local',
      target: targetPath,
      file: rel,
      baseDir: resolved,
      html,
      byteLength: Buffer.byteLength(html, 'utf8'),
    });
  }

  return pages;
}

export async function resolveLocalAsset(
  baseDir: string,
  pageFile: string,
  ref: string
): Promise<LocalAssetInfo> {
  const cleanRef = ref.trim().split('?')[0].split('#')[0];
  if (!cleanRef) return { exists: false };

  let decoded = cleanRef;
  try {
    decoded = decodeURIComponent(cleanRef);
  } catch {
    decoded = cleanRef;
  }

  const resolvedBase = path.resolve(baseDir);
  const pageDir = path.dirname(path.resolve(resolvedBase, pageFile));

  const candidate = decoded.startsWith('/')
    ? path.resolve(resolvedBase, decoded.replace(/^\/+/, ''))
    : path.resolve(pageDir, decoded);

  const relativeToBase = path.relative(resolvedBase, candidate);
  if (relativeToBase.startsWith('..') || path.isAbsolute(relativeToBase)) {
    return { exists: false };
  }

  try {
    const stat = await fs.stat(candidate);
    if (!stat.isFile()) {
      return { exists: false };
    }
    return {
      exists: true,
      byteLength: stat.size,
      resolvedPath: candidate,
    };
  } catch {
    return { exists: false };
  }
}
