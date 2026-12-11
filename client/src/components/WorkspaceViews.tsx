import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Loader2,
  Monitor,
  Plus,
  Presentation,
  Printer,
  RefreshCw,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
} from 'lucide-react';
import type { WorkspaceFile } from '../../../shared/src/index.ts';
import { useWorkspace } from '../context/WorkspaceContext';
import { ArchitectureCanvas } from './ArchitectureCanvas';

interface PreviewLogEntry {
  id: number;
  level: 'log' | 'warn' | 'error';
  message: string;
}

function hashString(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function normalizePreviewRef(baseFile: string, ref: string): string | null {
  const trimmed = ref.trim();
  if (!trimmed || /^(?:[a-z]+:|\/\/|#|data:|blob:|mailto:)/i.test(trimmed)) {
    return null;
  }
  const withoutQuery = trimmed.split(/[?#]/)[0];
  if (!withoutQuery) return null;

  const isRootRelative = withoutQuery.startsWith('/');
  const parts = isRootRelative ? [] : baseFile.split('/').slice(0, -1);
  for (const seg of withoutQuery.replace(/^\/+/, '').split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function resolveFileKey(files: Record<string, WorkspaceFile>, path: string | null): string | null {
  if (!path) return null;
  if (files[path]) return path;
  if (files[`${path}.js`]) return `${path}.js`;
  if (files[`${path}.mjs`]) return `${path}.mjs`;
  if (files[`${path}/index.html`]) return `${path}/index.html`;
  return null;
}

function buildSandboxedPreviewHtml(
  files: Record<string, WorkspaceFile>,
  requestedEntry = 'index.html'
): {
  supported: boolean;
  html: string;
  entryPath: string;
  htmlEntries: string[];
  hash: string;
  reason?: string;
} {
  const htmlEntries = Object.keys(files)
    .filter((p) => /\.html?$/i.test(p))
    .sort((a, b) => (a === 'index.html' ? -1 : b === 'index.html' ? 1 : a.localeCompare(b)));

  const entryFile = files[requestedEntry]
    ? files[requestedEntry]
    : htmlEntries.length > 0
      ? files[htmlEntries[0]]
      : undefined;

  if (!entryFile) {
    return {
      supported: false,
      html: '',
      entryPath: '',
      htmlEntries,
      hash: 'none',
      reason: 'No HTML file found in this workspace. Web preview renders HTML/CSS/JS projects.',
    };
  }

  const entryPath = entryFile.path;
  let html = entryFile.content;

  // Inline local stylesheets referenced via <link rel="stylesheet" href="...">
  html = html.replace(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/gi, (match, href: string) => {
    const candidate = normalizePreviewRef(entryPath, href);
    const resolved = resolveFileKey(files, candidate);
    if (!resolved) return match;
    if (!/rel=["']stylesheet["']/i.test(match) && !/\.css$/i.test(resolved)) {
      return match;
    }
    return `<style data-preview-source="${resolved}">\n${files[resolved].content}\n</style>`;
  });

  // Build inline module registry for JS, CSS, and JSON imports so modules work inside srcDoc
  const moduleMap: Record<string, string> = {};
  for (const [path, file] of Object.entries(files)) {
    if (/\.(js|mjs|css|json)$/i.test(path)) {
      moduleMap[path] = file.content;
    }
  }
  const encodedModules = JSON.stringify(moduleMap).replace(/<\/script/gi, '<\\/script');

  const moduleRuntime = `<script>
(function() {
  var modules = ${encodedModules};
  var cache = {};
  function resolvePath(base, rel) {
    var clean = String(rel || '').split(/[?#]/)[0];
    var parts = clean.charAt(0) === '/' ? [] : String(base || '').split('/').slice(0, -1);
    var segs = clean.replace(/^\\/+/, '').split('/');
    for (var i = 0; i < segs.length; i++) {
      var seg = segs[i];
      if (!seg || seg === '.') continue;
      if (seg === '..') parts.pop();
      else parts.push(seg);
    }
    var joined = parts.join('/');
    if (modules[joined] !== undefined) return joined;
    if (modules[joined + '.js'] !== undefined) return joined + '.js';
    if (modules[joined + '.mjs'] !== undefined) return joined + '.mjs';
    return joined;
  }
  function mapNamedBindings(names) {
    return names.replace(/\\b([a-zA-Z0-9_$]+)\\s+as\\s+([a-zA-Z0-9_$]+)\\b/g, '$1: $2');
  }
  function transformSource(path, source) {
    var exportNames = [];
    var exportBlocks = [];
    var transformed = String(source)
      .replace(/import\\s+([a-zA-Z0-9_$]+)\\s*,\\s*\\{([^}]+)\\}\\s+from\\s+['"]([^'"]+)['"];?/g, function(_, defName, names, spec) {
        var depPath = JSON.stringify(resolvePath(path, spec));
        return 'var __m_' + defName + ' = __req(' + depPath + '); var ' + defName + ' = __m_' + defName + '.default; var {' + mapNamedBindings(names) + '} = __m_' + defName + ';';
      })
      .replace(/import\\s+\\*\\s+as\\s+([a-zA-Z0-9_$]+)\\s+from\\s+['"]([^'"]+)['"];?/g, function(_, alias, spec) {
        var depPath = resolvePath(path, spec);
        return 'var ' + alias + ' = __req(' + JSON.stringify(depPath) + ');';
      })
      .replace(/import\\s+\\{([^}]+)\\}\\s+from\\s+['"]([^'"]+)['"];?/g, function(_, names, spec) {
        var depPath = resolvePath(path, spec);
        return 'var {' + mapNamedBindings(names) + '} = __req(' + JSON.stringify(depPath) + ');';
      })
      .replace(/import\\s+([a-zA-Z0-9_$]+)\\s+from\\s+['"]([^'"]+)['"];?/g, function(_, defName, spec) {
        var depPath = resolvePath(path, spec);
        return 'var ' + defName + ' = __req(' + JSON.stringify(depPath) + ').default;';
      })
      .replace(/import\\s+['"]([^'"]+)['"];?/g, function(_, spec) {
        var depPath = resolvePath(path, spec);
        return '__req(' + JSON.stringify(depPath) + ');';
      })
      .replace(/export\\s+\\*\\s+from\\s+['"]([^'"]+)['"];?/g, function(_, spec) {
        var depPath = resolvePath(path, spec);
        return 'Object.assign(exports, __req(' + JSON.stringify(depPath) + '));';
      })
      .replace(/export\\s+\\{([^}]+)\\}\\s+from\\s+['"]([^'"]+)['"];?/g, function(_, list, spec) {
        var depPath = resolvePath(path, spec);
        var items = list.split(',');
        var lines = ['var __re_' + exportNames.length + ' = __req(' + JSON.stringify(depPath) + ');'];
        for (var i = 0; i < items.length; i++) {
          var item = items[i].trim();
          if (!item) continue;
          var aliasMatch = item.match(/^([a-zA-Z0-9_$]+)\\s+as\\s+([a-zA-Z0-9_$]+)$/);
          var srcKey = aliasMatch ? aliasMatch[1] : item;
          var dstKey = aliasMatch ? aliasMatch[2] : item;
          lines.push('exports[' + JSON.stringify(dstKey) + '] = __re_' + exportNames.length + '[' + JSON.stringify(srcKey) + '];');
        }
        return lines.join(' ');
      })
      .replace(/export\\s+default\\s+/g, 'exports.default = ')
      .replace(/export\\s+async\\s+function\\s+([a-zA-Z0-9_$]+)/g, function(_, name) {
        exportNames.push(name);
        return 'async function ' + name;
      })
      .replace(/export\\s+function\\s+([a-zA-Z0-9_$]+)/g, function(_, name) {
        exportNames.push(name);
        return 'function ' + name;
      })
      .replace(/export\\s+class\\s+([a-zA-Z0-9_$]+)/g, function(_, name) {
        exportNames.push(name);
        return 'class ' + name;
      })
      .replace(/export\\s+(?:const|let|var)\\s+([a-zA-Z0-9_$]+)/g, function(_, name) {
        exportNames.push(name);
        return 'var ' + name;
      })
      .replace(/export\\s+\\{([^}]+)\\};?/g, function(_, list) {
        exportBlocks.push(list);
        return '';
      });
    for (var i = 0; i < exportNames.length; i++) {
      var n = exportNames[i];
      transformed += '\\nexports[' + JSON.stringify(n) + '] = ' + n + ';';
    }
    for (var j = 0; j < exportBlocks.length; j++) {
      var items = exportBlocks[j].split(',');
      for (var k = 0; k < items.length; k++) {
        var item = items[k].trim();
        if (!item) continue;
        var aliasMatch = item.match(/^([a-zA-Z0-9_$]+)\\s+as\\s+([a-zA-Z0-9_$]+)$/);
        if (aliasMatch) {
          transformed += '\\nexports[' + JSON.stringify(aliasMatch[2]) + '] = ' + aliasMatch[1] + ';';
        } else {
          transformed += '\\nexports[' + JSON.stringify(item) + '] = ' + item + ';';
        }
      }
    }
    return transformed;
  }
  function loadModule(path) {
    if (cache[path]) return cache[path];
    var source = modules[path];
    if (source === undefined) throw new Error('Module not found: ' + path);
    if (/\\.css$/i.test(path)) {
      var styleEl = document.createElement('style');
      styleEl.setAttribute('data-preview-css', path);
      styleEl.textContent = source;
      (document.head || document.documentElement).appendChild(styleEl);
      var cssExports = { default: source };
      cache[path] = cssExports;
      return cssExports;
    }
    if (/\\.json$/i.test(path)) {
      var jsonData = JSON.parse(source);
      var jsonExports = { default: jsonData };
      cache[path] = jsonExports;
      return jsonExports;
    }
    var exports = {};
    cache[path] = exports;
    var fn = new Function('exports', '__req', transformSource(path, source));
    fn(exports, loadModule);
    return exports;
  }
  function whenReady(deferred, fn) {
    if (deferred && document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  }
  window.__smRunModule = function(path, deferred) {
    whenReady(deferred, function() {
      try {
        loadModule(path);
      } catch (err) {
        console.error('Preview runtime error (' + path + '): ' + (err && err.message ? err.message : String(err)));
      }
    });
  };
  window.__smRunInlineModule = function(basePath, code, deferred) {
    whenReady(deferred, function() {
      try {
        var exports = {};
        var fn = new Function('exports', '__req', transformSource(basePath, code));
        fn(exports, loadModule);
      } catch (err) {
        console.error('Preview inline script error: ' + (err && err.message ? err.message : String(err)));
      }
    });
  };
})();
<\\/script>`;

  let needsRuntime = false;
  html = html.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (match, attrs: string, body: string) => {
    const typeMatch = attrs.match(/\btype=["']([^"']+)["']/i);
    const scriptType = typeMatch ? typeMatch[1].toLowerCase() : '';
    if (scriptType && !/javascript|module/.test(scriptType)) {
      return match;
    }
    const isDeferred = scriptType === 'module' || /\bdefer\b/i.test(attrs);

    const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i);
    if (srcMatch) {
      const candidate = normalizePreviewRef(entryPath, srcMatch[1]);
      const resolved = resolveFileKey(files, candidate);
      if (!resolved) return match;
      needsRuntime = true;
      return `<script>window.__smRunModule(${JSON.stringify(resolved)}, ${isDeferred ? 'true' : 'false'});</script>`;
    }

    if (scriptType === 'module' || /\b(?:import|export)\s/.test(body)) {
      needsRuntime = true;
      const encodedInline = JSON.stringify(body).replace(/<\/script/gi, '<\\/script');
      return `<script>window.__smRunInlineModule(${JSON.stringify(entryPath)}, ${encodedInline}, ${isDeferred ? 'true' : 'false'});</script>`;
    }

    return match;
  });

  // Inject console, sandboxed storage/history polyfills, runtime error, and HTML link bridge
  const consoleBridge = `<script>
(function() {
  function makeMemoryStorage() {
    var store = Object.create(null);
    return {
      getItem: function(k) { return Object.prototype.hasOwnProperty.call(store, String(k)) ? store[String(k)] : null; },
      setItem: function(k, v) { store[String(k)] = String(v); },
      removeItem: function(k) { delete store[String(k)]; },
      clear: function() { store = Object.create(null); },
      key: function(i) { var keys = Object.keys(store); return i >= 0 && i < keys.length ? keys[i] : null; },
      get length() { return Object.keys(store).length; }
    };
  }
  ['localStorage', 'sessionStorage'].forEach(function(prop) {
    try {
      var s = window[prop];
      s.setItem('__sm_probe__', '1');
      s.removeItem('__sm_probe__');
    } catch (e) {
      var mem = makeMemoryStorage();
      try {
        Object.defineProperty(window, prop, { configurable: true, enumerable: true, get: function() { return mem; } });
      } catch (e2) {}
    }
  });
  try {
    ['pushState', 'replaceState'].forEach(function(fnName) {
      var origFn = window.history && window.history[fnName];
      if (!origFn) return;
      window.history[fnName] = function() {
        try { return origFn.apply(window.history, arguments); } catch (e) {}
      };
    });
  } catch (e) {}
  function emit(level, args) {
    try {
      var text = Array.prototype.slice.call(args).map(function(a) {
        if (typeof a === 'string') return a;
        try { return JSON.stringify(a); } catch (e) { return String(a); }
      }).join(' ');
      window.parent.postMessage({ source: 'studiomesh-preview', level: level, message: text }, '*');
    } catch (e) {}
  }
  ['log', 'warn', 'error'].forEach(function(lvl) {
    var orig = console[lvl];
    console[lvl] = function() {
      emit(lvl, arguments);
      if (orig) return orig.apply(console, arguments);
    };
  });
  window.alert = function(msg) { emit('log', ['[Alert]', msg]); };
  window.addEventListener('error', function(ev) {
    emit('error', [ev.message || 'Uncaught preview error']);
  });
  window.addEventListener('unhandledrejection', function(ev) {
    emit('error', ['Unhandled promise rejection: ' + (ev.reason && ev.reason.message ? ev.reason.message : String(ev.reason))]);
  });
  document.addEventListener('click', function(ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!el) return;
    var href = el.getAttribute('href') || '';
    if (!href || href.charAt(0) === '#' || /^(?:https?:|mailto:|tel:|javascript:)/i.test(href)) return;
    if (/\\.html?(?:[?#].*)?$/i.test(href)) {
      ev.preventDefault();
      window.parent.postMessage({ source: 'studiomesh-preview-nav', href: href }, '*');
    }
  });
})();
<\\/script>`;

  const injectedHeadScripts =
    consoleBridge.replace('<\\/script>', '</script>') +
    (needsRuntime ? `\n${moduleRuntime.replace('<\\/script>', '</script>')}` : '');

  if (/<head[^>]*>/i.test(html)) {
    html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${injectedHeadScripts}`);
  } else {
    html = `${injectedHeadScripts}\n${html}`;
  }

  return {
    supported: true,
    html,
    entryPath,
    htmlEntries,
    hash: hashString(html),
  };
}

export const PreviewView: React.FC = () => {
  const { activeRoom } = useWorkspace();
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [selectedEntry, setSelectedEntry] = useState<string>('index.html');
  const [refreshSeed, setRefreshSeed] = useState(0);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [logs, setLogs] = useState<PreviewLogEntry[]>([]);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const logSeq = useRef(1);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as {
        source?: string;
        level?: 'log' | 'warn' | 'error';
        message?: string;
        href?: string;
      } | null;
      if (data?.source === 'studiomesh-preview-nav' && typeof data.href === 'string' && activeRoom) {
        const candidate = normalizePreviewRef(selectedEntry, data.href);
        const resolved = resolveFileKey(activeRoom.files, candidate);
        if (resolved) {
          setLogs([]);
          setSelectedEntry(resolved);
        }
        return;
      }
      if (data?.source !== 'studiomesh-preview' || typeof data.message !== 'string') return;
      const lvl = data.level === 'warn' || data.level === 'error' ? data.level : 'log';
      setLogs((prev) => [
        ...prev.slice(-99),
        { id: logSeq.current++, level: lvl, message: data.message! },
      ]);
      if (lvl === 'error') setConsoleOpen(true);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [activeRoom, selectedEntry]);

  const preview = useMemo(() => {
    if (!activeRoom) {
      return { supported: false, html: '', entryPath: '', htmlEntries: [] as string[], hash: 'empty' };
    }
    return buildSandboxedPreviewHtml(activeRoom.files, selectedEntry);
  }, [activeRoom, selectedEntry, refreshSeed]);

  useEffect(() => {
    setLogs([]);
  }, [preview.entryPath, preview.hash, refreshSeed]);

  if (!activeRoom) return null;

  const widthClass =
    viewport === 'mobile'
      ? 'max-w-[390px]'
      : viewport === 'tablet'
        ? 'max-w-[768px]'
        : 'max-w-full';

  return (
    <div className="flex h-full flex-col bg-zinc-100 dark:bg-[#09090b]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2 dark:border-zinc-800 dark:bg-[#111115]">
        <div className="flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-200">
          <Eye className="h-4 w-4 text-indigo-400" />
          <span>Sandboxed Preview</span>
          {preview.htmlEntries.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] uppercase tracking-wide text-zinc-400">Entry</span>
              <select
                aria-label="Preview HTML entry page"
                value={preview.entryPath}
                onChange={(e) => {
                  setLogs([]);
                  setSelectedEntry(e.target.value);
                }}
                className="rounded-md border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-[11px] text-zinc-700 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                {preview.htmlEntries.map((entry) => (
                  <option key={entry} value={entry}>
                    {entry}
                  </option>
                ))}
              </select>
            </div>
          )}
          <span
            title="All workspace CSS and JS modules imported from this HTML entry run bundled inside this isolated sandbox."
            className="rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[10px] text-indigo-400"
          >
            {Object.keys(activeRoom.files).filter((p) => /\.(css|js|mjs|json)$/i.test(p)).length} linked assets
          </span>
          <span className="rounded bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[10px] text-emerald-500">
            isolated null-origin
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setConsoleOpen((o) => !o)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium ${
              consoleOpen
                ? 'border-indigo-500/50 bg-indigo-500/10 text-indigo-400'
                : 'border-zinc-200 bg-white text-zinc-600 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300'
            }`}
          >
            <Terminal className="h-3.5 w-3.5" />
            Console ({logs.length})
          </button>
          <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              title="Desktop viewport"
              aria-label="Desktop viewport"
              className={`rounded p-1 ${
                viewport === 'desktop'
                  ? 'bg-white text-indigo-500 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                  : 'text-zinc-400'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('tablet')}
              title="Tablet viewport"
              aria-label="Tablet viewport"
              className={`rounded p-1 ${
                viewport === 'tablet'
                  ? 'bg-white text-indigo-500 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                  : 'text-zinc-400'
              }`}
            >
              <Tablet className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              title="Mobile viewport"
              aria-label="Mobile viewport"
              className={`rounded p-1 ${
                viewport === 'mobile'
                  ? 'bg-white text-indigo-500 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                  : 'text-zinc-400'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setLogs([]);
              setRefreshSeed((s) => s + 1);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 items-stretch justify-center overflow-auto p-4">
        {preview.supported ? (
          <iframe
            ref={iframeRef}
            key={`${preview.entryPath}:${refreshSeed}:${preview.hash}`}
            title="Workspace Preview"
            sandbox="allow-scripts"
            srcDoc={preview.html}
            className={`h-full min-h-[340px] w-full ${widthClass} rounded-xl border border-zinc-200 bg-zinc-950 shadow-lg transition-all dark:border-zinc-800`}
          />
        ) : (
          <div className="flex max-w-md flex-col items-center justify-center text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-200 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
              <Eye className="h-6 w-6" />
            </div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              No HTML Entry Found
            </h3>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {preview.reason}
            </p>
          </div>
        )}
      </div>

      {consoleOpen && (
        <div className="flex h-40 flex-col border-t border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#101014]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-3 py-1.5 text-xs dark:border-zinc-800">
            <span className="font-semibold text-zinc-700 dark:text-zinc-200">
              Preview Console Output
            </span>
            <button
              type="button"
              onClick={() => setLogs([])}
              className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200"
            >
              <Trash2 className="h-3 w-3" />
              Clear
            </button>
          </div>
          <div className="flex-1 space-y-1 overflow-y-auto p-2.5 font-mono text-[11px]">
            {logs.length === 0 ? (
              <p className="text-zinc-400">No console messages captured yet.</p>
            ) : (
              logs.map((entry) => (
                <div
                  key={entry.id}
                  className={
                    entry.level === 'error'
                      ? 'text-rose-500'
                      : entry.level === 'warn'
                        ? 'text-amber-400'
                        : 'text-zinc-600 dark:text-zinc-300'
                  }
                >
                  [{entry.level}] {entry.message}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const ArchitectureView: React.FC<{
  onOpenFileInCode?: (path: string) => void;
  onAskArchitect?: (nodePath: string) => void;
}> = ({ onOpenFileInCode, onAskArchitect }) => {
  return (
    <ArchitectureCanvas
      onOpenFileInCode={onOpenFileInCode}
      onAskArchitect={onAskArchitect}
    />
  );
};

export const DocumentsView: React.FC = () => {
  const { activeRoom, myRole, updateDocumentContent } = useWorkspace();
  const [selectedDocId, setSelectedDocId] = useState<string | null>(
    activeRoom?.documents[0]?.id ?? null
  );
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');

  if (!activeRoom) return null;

  const canEdit = myRole === 'owner' || myRole === 'editor';
  const docs = activeRoom.documents;
  const currentDoc = docs.find((d) => d.id === selectedDocId) ?? docs[0] ?? null;

  const handleDownloadMd = () => {
    if (!currentDoc) return;
    const blob = new Blob([currentDoc.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentDoc.filePath.split('/').pop() || `${currentDoc.title}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePrintPdf = () => {
    if (!currentDoc) return;
    const w = window.open('', '_blank', 'noopener,noreferrer');
    if (!w) return;
    const escaped = currentDoc.content
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    w.document.write(
      `<!doctype html><html><head><title>${currentDoc.title}</title><style>body{font-family:system-ui,sans-serif;max-width:820px;margin:40px auto;padding:0 20px;line-height:1.6;color:#111}pre{white-space:pre-wrap;font-family:ui-monospace,monospace;font-size:13px;background:#f8fafc;padding:16px;border-radius:8px;border:1px solid #e2e8f0}</style></head><body><h1>${currentDoc.title}</h1><pre>${escaped}</pre><script>window.print();</script></body></html>`
    );
    w.document.close();
  };

  return (
    <div className="flex h-full flex-col bg-zinc-50 dark:bg-[#09090b]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2.5 dark:border-zinc-800 dark:bg-[#111115]">
        <div className="flex items-center gap-2">
          <FileText className="h-4 w-4 text-indigo-400" />
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Project Documents
          </span>
        </div>
        {currentDoc && (
          <div className="flex items-center gap-1.5">
            <div className="flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setMode('edit')}
                className={`rounded px-2 py-0.5 font-medium ${
                  mode === 'edit'
                    ? 'bg-white text-indigo-500 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                    : 'text-zinc-500'
                }`}
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setMode('preview')}
                className={`rounded px-2 py-0.5 font-medium ${
                  mode === 'preview'
                    ? 'bg-white text-indigo-500 shadow-xs dark:bg-zinc-800 dark:text-indigo-300'
                    : 'text-zinc-500'
                }`}
              >
                Preview
              </button>
            </div>
            <button
              type="button"
              onClick={handleDownloadMd}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5" />
              .md
            </button>
            <button
              type="button"
              onClick={handlePrintPdf}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Printer className="h-3.5 w-3.5" />
              PDF
            </button>
          </div>
        )}
      </div>

      {!currentDoc ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <FileText className="mb-2 h-8 w-8 text-zinc-400" />
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            No generated documents yet
          </p>
          <p className="mt-1 max-w-sm text-xs text-zinc-500">
            Ask the Documentation Agent in the right panel to draft a README, SRS, or Project Report from your codebase.
          </p>
        </div>
      ) : (
        <div className="grid min-h-0 flex-1 lg:grid-cols-[220px_1fr]">
          <div className="border-b border-zinc-200 bg-white p-2 lg:border-b-0 lg:border-r dark:border-zinc-800 dark:bg-[#111115]">
            {docs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                onClick={() => setSelectedDocId(doc.id)}
                className={`w-full rounded-lg px-3 py-2 text-left text-xs ${
                  doc.id === currentDoc.id
                    ? 'bg-indigo-500/15 font-medium text-indigo-500 dark:text-indigo-300'
                    : 'text-zinc-600 hover:bg-zinc-100 dark:text-zinc-300 dark:hover:bg-zinc-800'
                }`}
              >
                <div className="truncate">{doc.title}</div>
                <div className="text-[10px] uppercase text-zinc-400">
                  {doc.kind} · {doc.filePath}
                </div>
              </button>
            ))}
          </div>
          <div className="flex min-h-0 flex-col p-4">
            {mode === 'edit' ? (
              <textarea
                value={currentDoc.content}
                readOnly={!canEdit}
                onChange={(e) => updateDocumentContent(currentDoc.id, e.target.value)}
                className="h-full min-h-[260px] w-full resize-none rounded-xl border border-zinc-200 bg-white p-4 font-mono text-xs leading-relaxed text-zinc-800 outline-none focus:border-indigo-500 dark:border-zinc-800 dark:bg-[#111115] dark:text-zinc-200"
              />
            ) : (
              <div className="h-full overflow-y-auto rounded-xl border border-zinc-200 bg-white p-6 text-xs leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-[#111115] dark:text-zinc-200">
                <pre className="whitespace-pre-wrap font-sans">{currentDoc.content}</pre>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export const PresentationsView: React.FC = () => {
  const { activeRoom, myRole, addSlide, updateSlide, exportDeckPptx } = useWorkspace();
  const [slideIndex, setSlideIndex] = useState(0);
  const [exportingPptx, setExportingPptx] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  if (!activeRoom) return null;

  const canEdit = myRole === 'owner' || myRole === 'editor';
  const slides = activeRoom.deck.slides;
  const safeIdx = Math.min(slideIndex, Math.max(0, slides.length - 1));
  const activeSlide = slides[safeIdx];

  const handlePptxExport = async () => {
    setExportingPptx(true);
    setExportError(null);
    const res = await exportDeckPptx();
    if (!res.ok) setExportError(res.error || 'PPTX export failed.');
    setExportingPptx(false);
  };

  const handlePrintPdf = () => {
    const w = window.open('', '_blank', 'noopener,noreferrer');
    if (!w) return;
    const slidesHtml = slides
      .map(
        (s, i) => `
      <section style="page-break-after:always;padding:42px;border:1px solid #e4e4e7;border-radius:14px;margin-bottom:24px;">
        <div style="font-size:12px;color:#6366f1;font-weight:700;">SLIDE ${i + 1} OF ${slides.length}</div>
        <h2 style="font-size:28px;margin:8px 0 4px;">${s.title}</h2>
        ${s.subtitle ? `<p style="color:#52525b;margin:0 0 18px;">${s.subtitle}</p>` : ''}
        <ul style="font-size:16px;line-height:1.7;">${s.bullets.map((b) => `<li>${b}</li>`).join('')}</ul>
        ${s.speakerNotes ? `<p style="margin-top:20px;font-size:12px;color:#71717a;"><strong>Notes:</strong> ${s.speakerNotes}</p>` : ''}
      </section>`
      )
      .join('');
    w.document.write(
      `<!doctype html><html><head><title>${activeRoom.deck.title}</title></head><body style="font-family:system-ui,sans-serif;max-width:900px;margin:30px auto;color:#111;"><h1>${activeRoom.deck.title}</h1><p>${activeRoom.deck.subtitle}</p>${slidesHtml}<script>window.print();</script></body></html>`
    );
    w.document.close();
  };

  return (
    <div className="flex h-full flex-col bg-zinc-50 dark:bg-[#09090b]">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2.5 dark:border-zinc-800 dark:bg-[#111115]">
        <div className="flex items-center gap-2">
          <Presentation className="h-4 w-4 text-indigo-400" />
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            {activeRoom.deck.title}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {slides.length > 0 && (
            <>
              <button
                type="button"
                disabled={exportingPptx}
                onClick={() => void handlePptxExport()}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                {exportingPptx ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Export .pptx
              </button>
              <button
                type="button"
                onClick={handlePrintPdf}
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Printer className="h-3.5 w-3.5" />
                PDF
              </button>
            </>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                addSlide({
                  title: `New Slide ${slides.length + 1}`,
                  subtitle: 'Editable draft slide',
                  bullets: ['Add key takeaway from your project'],
                });
                setSlideIndex(slides.length);
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Slide
            </button>
          )}
        </div>
      </div>

      {exportError && (
        <div className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-1.5 text-xs text-rose-500">
          {exportError}
        </div>
      )}

      {slides.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <Presentation className="mb-2 h-8 w-8 text-zinc-400" />
          <p className="text-sm font-medium text-zinc-800 dark:text-zinc-200">
            No slides in deck yet
          </p>
          <p className="mt-1 max-w-sm text-xs text-zinc-500">
            Add a slide manually or ask the Presentation Agent in the right panel to generate a deck from your codebase.
          </p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-6">
          <div className="w-full max-w-2xl rounded-2xl border border-zinc-200 bg-gradient-to-br from-white to-zinc-100 p-8 shadow-xl dark:border-zinc-800 dark:from-[#14141a] dark:to-[#0c0c10]">
            <div className="mb-4 text-[11px] font-semibold uppercase tracking-wider text-indigo-400">
              Slide {safeIdx + 1} of {slides.length}
            </div>
            {canEdit ? (
              <input
                value={activeSlide.title}
                onChange={(e) => updateSlide(activeSlide.id, { title: e.target.value })}
                className="w-full bg-transparent text-2xl font-bold text-zinc-900 outline-none dark:text-zinc-100"
              />
            ) : (
              <h2 className="text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                {activeSlide.title}
              </h2>
            )}
            {activeSlide.subtitle && (
              <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
                {activeSlide.subtitle}
              </p>
            )}
            <ul className="mt-6 space-y-2.5 text-sm text-zinc-700 dark:text-zinc-200">
              {activeSlide.bullets.map((b, i) => (
                <li key={i} className="flex items-start gap-2.5">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-indigo-500" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>
            {activeSlide.codeHighlight && (
              <div className="mt-4 inline-block rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] text-emerald-500">
                Source: {activeSlide.codeHighlight}
              </div>
            )}
            {activeSlide.speakerNotes && (
              <div className="mt-6 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-400">
                <strong>Speaker notes:</strong> {activeSlide.speakerNotes}
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center gap-3">
            <button
              type="button"
              disabled={safeIdx === 0}
              onClick={() => setSlideIndex((i) => Math.max(0, i - 1))}
              className="rounded-lg border border-zinc-300 p-2 text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-xs text-zinc-500">
              {safeIdx + 1} / {slides.length}
            </span>
            <button
              type="button"
              disabled={safeIdx >= slides.length - 1}
              onClick={() => setSlideIndex((i) => Math.min(slides.length - 1, i + 1))}
              className="rounded-lg border border-zinc-300 p-2 text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
