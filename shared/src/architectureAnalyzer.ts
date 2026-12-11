import type { WorkspaceFile } from './index.js';

export type ArchitectureLayer =
  | 'entry'
  | 'routes'
  | 'components'
  | 'services'
  | 'types'
  | 'config'
  | 'external';

export interface ArchitectureNode {
  id: string;
  label: string;
  path: string;
  layer: ArchitectureLayer;
  language: string;
  lines: number;
  exports: string[];
  kind: 'file' | 'external';
}

export interface ArchitectureEdge {
  id: string;
  from: string;
  to: string;
  kind: 'import' | 'asset' | 'package';
  rawSpecifier: string;
}

export interface ArchitectureMetrics {
  fileCount: number;
  internalEdgeCount: number;
  externalEdgeCount: number;
  entryPoints: string[];
  orphanFiles: string[];
  circularPairs: Array<[string, string]>;
}

export interface ArchitectureGraph {
  nodes: ArchitectureNode[];
  edges: ArchitectureEdge[];
  metrics: ArchitectureMetrics;
  analyzedAt: string;
}

function classifyLayer(filePath: string): ArchitectureLayer {
  const lower = filePath.toLowerCase();
  const base = lower.split('/').pop() ?? lower;

  if (
    lower === 'index.html' ||
    lower.endsWith('/index.html') ||
    /^src\/(app|main|index|server|pipeline)\.[a-z]+$/.test(lower) ||
    base === 'main.py' ||
    base === 'app.py'
  ) {
    return 'entry';
  }
  if (lower.includes('/routes/') || lower.includes('/api/') || lower.includes('/controllers/')) {
    return 'routes';
  }
  if (
    lower.includes('/components/') ||
    lower.includes('/views/') ||
    lower.endsWith('.css') ||
    lower.endsWith('.scss')
  ) {
    return 'components';
  }
  if (lower.includes('/types/') || lower.endsWith('.d.ts')) {
    return 'types';
  }
  if (
    lower.includes('/services/') ||
    lower.includes('/data/') ||
    lower.includes('/utils/') ||
    lower.includes('/store/') ||
    lower.includes('/models/') ||
    lower.endsWith('.py') ||
    lower.endsWith('.ts') ||
    lower.endsWith('.js')
  ) {
    return 'services';
  }
  return 'config';
}

function extractExports(content: string, language: string): string[] {
  const symbols = new Set<string>();
  if (language === 'python') {
    for (const m of content.matchAll(/^(?:def|class)\s+([a-zA-Z0-9_]+)/gm)) {
      if (!m[1].startsWith('_')) symbols.add(m[1]);
    }
    return Array.from(symbols).slice(0, 12);
  }

  for (const m of content.matchAll(
    /export\s+(?:async\s+)?(?:function|const|let|var|class|interface|type|enum)\s+([a-zA-Z0-9_$]+)/g
  )) {
    symbols.add(m[1]);
  }
  if (/export\s+default\b/.test(content)) {
    symbols.add('default');
  }
  return Array.from(symbols).slice(0, 12);
}

function normalizePosix(parts: string[]): string {
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

function resolveRelativeImport(
  fromPath: string,
  specifier: string,
  fileKeys: Set<string>
): string | null {
  const baseDirParts = fromPath.split('/').slice(0, -1);
  const rawJoined = normalizePosix([...baseDirParts, ...specifier.split('/')]);

  const candidates = [rawJoined];
  // TypeScript ESM often imports './foo.js' when actual file is './foo.ts' or './foo.tsx'
  const withoutJsExt = rawJoined.replace(/\.(mjs|cjs|js)$/i, '');
  const exts = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.css', '.json'];

  for (const ext of exts) {
    candidates.push(`${withoutJsExt}${ext}`);
    candidates.push(`${rawJoined}${ext}`);
    candidates.push(`${withoutJsExt}/index${ext}`);
  }

  for (const cand of candidates) {
    if (fileKeys.has(cand)) return cand;
  }
  return null;
}

function resolvePythonImport(
  fromPath: string,
  moduleSpec: string,
  fileKeys: Set<string>
): string | null {
  const modPath = moduleSpec.replace(/\./g, '/');
  const fromDir = fromPath.split('/').slice(0, -1).join('/');
  const candidates = [
    fromDir ? `${fromDir}/${modPath}.py` : `${modPath}.py`,
    `${modPath}.py`,
    `src/${modPath}.py`,
    `${modPath}/__init__.py`,
  ];
  for (const cand of candidates) {
    if (fileKeys.has(cand)) return cand;
  }
  return null;
}

export function analyzeWorkspaceArchitecture(
  files: Record<string, WorkspaceFile>
): ArchitectureGraph {
  const filePaths = Object.keys(files)
    .filter((p) => !p.endsWith('/.gitkeep'))
    .sort();
  const fileKeySet = new Set(filePaths);

  const nodesMap = new Map<string, ArchitectureNode>();
  const edges: ArchitectureEdge[] = [];
  const edgeDedupe = new Set<string>();

  for (const filePath of filePaths) {
    const file = files[filePath];
    nodesMap.set(filePath, {
      id: filePath,
      label: filePath.split('/').pop() ?? filePath,
      path: filePath,
      layer: classifyLayer(filePath),
      language: file.language,
      lines: file.content ? file.content.split(/\r?\n/).length : 0,
      exports: extractExports(file.content, file.language),
      kind: 'file',
    });
  }

  const addEdge = (
    from: string,
    to: string,
    kind: ArchitectureEdge['kind'],
    rawSpecifier: string
  ) => {
    const dedupeKey = `${from}->${to}:${kind}`;
    if (edgeDedupe.has(dedupeKey) || from === to) return;
    edgeDedupe.add(dedupeKey);
    edges.push({
      id: dedupeKey,
      from,
      to,
      kind,
      rawSpecifier,
    });
  };

  const ensureExternalNode = (pkgName: string): string => {
    const id = `pkg:${pkgName}`;
    if (!nodesMap.has(id)) {
      nodesMap.set(id, {
        id,
        label: pkgName,
        path: pkgName,
        layer: 'external',
        language: 'package',
        lines: 0,
        exports: [],
        kind: 'external',
      });
    }
    return id;
  };

  for (const filePath of filePaths) {
    const file = files[filePath];
    const content = file.content;

    if (file.language === 'html' || filePath.endsWith('.html')) {
      const resolveHtmlRef = (rawRef: string): string | null => {
        const clean = rawRef.split(/[?#]/)[0].trim();
        if (!clean || /^(?:[a-z]+:|\/\/|#)/i.test(clean)) return null;
        if (clean.startsWith('/')) {
          const rootCandidate = clean.replace(/^\/+/, '');
          return fileKeySet.has(rootCandidate) ? rootCandidate : null;
        }
        const stripped = clean.replace(/^\.\//, '');
        return (
          resolveRelativeImport(filePath, clean, fileKeySet) ??
          (fileKeySet.has(stripped) ? stripped : null)
        );
      };

      for (const m of content.matchAll(/<script[^>]*\bsrc=["']([^"']+)["']/gi)) {
        const resolved = resolveHtmlRef(m[1]);
        if (resolved) addEdge(filePath, resolved, 'asset', m[1]);
      }
      for (const m of content.matchAll(/<link[^>]*\bhref=["']([^"']+)["']/gi)) {
        const resolved = resolveHtmlRef(m[1]);
        if (resolved) addEdge(filePath, resolved, 'asset', m[1]);
      }
      for (const m of content.matchAll(/<a[^>]*\bhref=["']([^"']+\.html?(?:[?#][^"']*)?)["']/gi)) {
        const resolved = resolveHtmlRef(m[1]);
        if (resolved) addEdge(filePath, resolved, 'asset', m[1]);
      }
      continue;
    }

    if (file.language === 'css' || filePath.endsWith('.css')) {
      for (const m of content.matchAll(/@import\s+(?:url\()?['"]([^'"]+)['"]\)?/gi)) {
        const spec = m[1].trim();
        if (spec.startsWith('/')) {
          const rootCand = spec.replace(/^\/+/, '');
          if (fileKeySet.has(rootCand)) addEdge(filePath, rootCand, 'asset', spec);
        } else {
          const resolved = resolveRelativeImport(filePath, spec, fileKeySet);
          if (resolved) addEdge(filePath, resolved, 'asset', spec);
        }
      }
      continue;
    }

    if (file.language === 'python' || filePath.endsWith('.py')) {
      for (const m of content.matchAll(/^\s*from\s+([a-zA-Z0-9_.]+)\s+import\b/gm)) {
        const mod = m[1].replace(/^\.+/, '');
        const resolved = resolvePythonImport(filePath, mod, fileKeySet);
        if (resolved) {
          addEdge(filePath, resolved, 'import', m[1]);
        } else if (!m[1].startsWith('.')) {
          const pkgId = ensureExternalNode(mod.split('.')[0]);
          addEdge(filePath, pkgId, 'package', m[1]);
        }
      }
      for (const m of content.matchAll(/^\s*import\s+([a-zA-Z0-9_.,\s]+)$/gm)) {
        const parts = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0].trim());
        for (const mod of parts) {
          if (!mod) continue;
          const resolved = resolvePythonImport(filePath, mod, fileKeySet);
          if (resolved) {
            addEdge(filePath, resolved, 'import', mod);
          } else {
            const pkgId = ensureExternalNode(mod.split('.')[0]);
            addEdge(filePath, pkgId, 'package', mod);
          }
        }
      }
      continue;
    }

    // JS / TS / ESM / CommonJS static import extraction
    const jsSpecifiers: string[] = [];
    for (const m of content.matchAll(
      /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g
    )) {
      jsSpecifiers.push(m[1]);
    }
    for (const m of content.matchAll(/(?:import|require)\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      jsSpecifiers.push(m[1]);
    }

    for (const spec of jsSpecifiers) {
      if (spec.startsWith('.')) {
        const resolved = resolveRelativeImport(filePath, spec, fileKeySet);
        if (resolved) {
          addEdge(filePath, resolved, 'import', spec);
        }
      } else if (!spec.startsWith('http://') && !spec.startsWith('https://')) {
        const pkgName = spec.startsWith('@')
          ? spec.split('/').slice(0, 2).join('/')
          : spec.split('/')[0];
        const pkgId = ensureExternalNode(pkgName);
        addEdge(filePath, pkgId, 'package', spec);
      }
    }
  }

  const internalEdges = edges.filter((e) => e.kind !== 'package');
  const connectedFiles = new Set<string>();
  for (const e of internalEdges) {
    connectedFiles.add(e.from);
    connectedFiles.add(e.to);
  }

  const orphanFiles = filePaths.filter(
    (p) => !connectedFiles.has(p) && !p.endsWith('.md') && p !== 'package.json' && p !== 'requirements.txt'
  );

  const entryPoints = filePaths.filter((p) => nodesMap.get(p)?.layer === 'entry');

  // Detect direct 2-node circular imports
  const circularPairs: Array<[string, string]> = [];
  const internalSet = new Set(internalEdges.map((e) => `${e.from}->${e.to}`));
  for (const e of internalEdges) {
    if (internalSet.has(`${e.to}->${e.from}`) && e.from < e.to) {
      circularPairs.push([e.from, e.to]);
    }
  }

  return {
    nodes: Array.from(nodesMap.values()),
    edges,
    metrics: {
      fileCount: filePaths.length,
      internalEdgeCount: internalEdges.length,
      externalEdgeCount: edges.length - internalEdges.length,
      entryPoints,
      orphanFiles,
      circularPairs,
    },
    analyzedAt: new Date().toISOString(),
  };
}
