import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Download,
  FileCode2,
  Image as ImageIcon,
  Maximize2,
  Network,
  Package,
  RefreshCw,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  analyzeWorkspaceArchitecture,
  type ArchitectureGraph,
  type ArchitectureLayer,
  type ArchitectureNode,
} from '../../../shared/src/architectureAnalyzer.ts';
import { useWorkspace } from '../context/WorkspaceContext';

const LAYER_ORDER: ArchitectureLayer[] = [
  'entry',
  'routes',
  'components',
  'services',
  'types',
  'config',
  'external',
];

const LAYER_LABELS: Record<ArchitectureLayer, string> = {
  entry: 'Entry Points',
  routes: 'Routes / API',
  components: 'UI & Styles',
  services: 'Services & Data',
  types: 'Types',
  config: 'Config & Docs',
  external: 'External Packages',
};

const LAYER_COLORS: Record<ArchitectureLayer, { fill: string; stroke: string; badge: string }> = {
  entry: { fill: '#1e1b4b', stroke: '#818cf8', badge: '#a5b4fc' },
  routes: { fill: '#064e3b', stroke: '#34d399', badge: '#6ee7b7' },
  components: { fill: '#312e81', stroke: '#a78bfa', badge: '#c4b5fd' },
  services: { fill: '#172554', stroke: '#38bdf8', badge: '#7dd3fc' },
  types: { fill: '#3b0764', stroke: '#e879f9', badge: '#f0abfc' },
  config: { fill: '#27272a', stroke: '#71717a', badge: '#d4d4d8' },
  external: { fill: '#451a03', stroke: '#f59e0b', badge: '#fcd34d' },
};

interface PositionedNode {
  node: ArchitectureNode;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const ArchitectureCanvas: React.FC<{
  onOpenFileInCode?: (path: string) => void;
  onAskArchitect?: (nodePath: string) => void;
}> = ({ onOpenFileInCode, onAskArchitect }) => {
  const { activeRoom, selectFile } = useWorkspace();
  const [graph, setGraph] = useState<ArchitectureGraph>(() =>
    analyzeWorkspaceArchitecture(activeRoom?.files ?? {})
  );
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showExternal, setShowExternal] = useState(true);
  const [showEdgeKinds, setShowEdgeKinds] = useState<{
    import: boolean;
    asset: boolean;
    package: boolean;
  }>({ import: true, asset: true, package: true });
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 24, y: 24 });
  const [dragging, setDragging] = useState(false);
  const dragOrigin = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const autoFittedRoomRef = useRef<string | null>(null);

  // Debounced static analysis refresh (700ms) on file edits
  useEffect(() => {
    if (!activeRoom) return;
    setIsRefreshing(true);
    const timer = setTimeout(() => {
      setGraph(analyzeWorkspaceArchitecture(activeRoom.files));
      setIsRefreshing(false);
    }, 700);
    return () => clearTimeout(timer);
  }, [activeRoom?.files, activeRoom?.id]);

  const visibleNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return graph.nodes.filter((n) => {
      if (!showExternal && n.kind === 'external') return false;
      if (q && !n.path.toLowerCase().includes(q) && !n.label.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [graph.nodes, showExternal, searchQuery]);

  const visibleNodeSet = useMemo(
    () => new Set(visibleNodes.map((n) => n.id)),
    [visibleNodes]
  );

  const visibleEdges = useMemo(
    () =>
      graph.edges.filter(
        (e) =>
          visibleNodeSet.has(e.from) &&
          visibleNodeSet.has(e.to) &&
          showEdgeKinds[e.kind]
      ),
    [graph.edges, visibleNodeSet, showEdgeKinds]
  );

  const nodeDegrees = useMemo(() => {
    const counts = new Map<string, { in: number; out: number }>();
    for (const e of visibleEdges) {
      const fromEntry = counts.get(e.from) ?? { in: 0, out: 0 };
      fromEntry.out += 1;
      counts.set(e.from, fromEntry);
      const toEntry = counts.get(e.to) ?? { in: 0, out: 0 };
      toEntry.in += 1;
      counts.set(e.to, toEntry);
    }
    return counts;
  }, [visibleEdges]);

  const layout = useMemo(() => {
    const colWidth = 236;
    const nodeW = 196;
    const nodeH = 66;
    const rowGap = 88;

    const activeLayers = LAYER_ORDER.filter((layer) =>
      visibleNodes.some((n) => n.layer === layer)
    );

    const positioned = new Map<string, PositionedNode>();
    let maxRows = 1;

    activeLayers.forEach((layer, colIdx) => {
      const colNodes = visibleNodes.filter((n) => n.layer === layer);
      maxRows = Math.max(maxRows, colNodes.length);
      colNodes.forEach((node, rowIdx) => {
        positioned.set(node.id, {
          node,
          x: colIdx * colWidth + 20,
          y: rowIdx * rowGap + 56,
          w: nodeW,
          h: nodeH,
        });
      });
    });

    const width = Math.max(640, activeLayers.length * colWidth + 40);
    const height = Math.max(420, maxRows * rowGap + 90);

    return { activeLayers, positioned, width, height, colWidth };
  }, [visibleNodes]);

  const fitToViewport = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nextZoom = Math.min(
      1.15,
      Math.max(
        0.38,
        Math.min((rect.width - 32) / layout.width, (rect.height - 32) / layout.height)
      )
    );
    const roundedZoom = Number(nextZoom.toFixed(2));
    const offsetX = Math.max(16, (rect.width - layout.width * roundedZoom) / 2);
    const offsetY = Math.max(16, (rect.height - layout.height * roundedZoom) / 2);
    setZoom(roundedZoom);
    setPan({ x: Math.round(offsetX), y: Math.round(offsetY) });
  }, [layout.width, layout.height]);

  useEffect(() => {
    if (!activeRoom) return;
    if (autoFittedRoomRef.current !== activeRoom.id) {
      autoFittedRoomRef.current = activeRoom.id;
      requestAnimationFrame(fitToViewport);
    }
  }, [activeRoom?.id, fitToViewport]);

  if (!activeRoom) return null;

  const focusNodeId = hoveredNodeId ?? selectedNodeId;
  const selectedNode = selectedNodeId
    ? graph.nodes.find((n) => n.id === selectedNodeId) ?? null
    : null;
  const hoveredEdge = hoveredEdgeId
    ? visibleEdges.find((e) => e.id === hoveredEdgeId) ?? null
    : null;

  const connectedNodeIds = new Set<string>();
  if (focusNodeId) {
    connectedNodeIds.add(focusNodeId);
    for (const e of visibleEdges) {
      if (e.from === focusNodeId) connectedNodeIds.add(e.to);
      if (e.to === focusNodeId) connectedNodeIds.add(e.from);
    }
  } else if (hoveredEdge) {
    connectedNodeIds.add(hoveredEdge.from);
    connectedNodeIds.add(hoveredEdge.to);
  }

  const openCodeFile = (path: string) => {
    if (onOpenFileInCode) {
      onOpenFileInCode(path);
    } else {
      selectFile(path);
    }
  };

  const handleExportSvg = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(layout.width));
    clone.setAttribute('height', String(layout.height));
    clone.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
    const g = clone.querySelector('g[data-canvas-group="true"]');
    if (g) g.setAttribute('transform', 'translate(0, 0) scale(1)');

    const serialized = new XMLSerializer().serializeToString(clone);
    const blob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeRoom.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}-architecture.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPng = () => {
    const svgEl = svgRef.current;
    if (!svgEl) return;
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(layout.width));
    clone.setAttribute('height', String(layout.height));
    clone.setAttribute('viewBox', `0 0 ${layout.width} ${layout.height}`);
    const g = clone.querySelector('g[data-canvas-group="true"]');
    if (g) g.setAttribute('transform', 'translate(0, 0) scale(1)');

    const serialized = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = layout.width * scale;
      canvas.height = layout.height * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#09090b';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          const pngUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = `${activeRoom.name.replace(/[^a-zA-Z0-9_-]+/g, '_')}-architecture.png`;
          a.click();
          URL.revokeObjectURL(pngUrl);
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const incomingEdges = selectedNode
    ? visibleEdges.filter((e) => e.to === selectedNode.id)
    : [];
  const outgoingEdges = selectedNode
    ? visibleEdges.filter((e) => e.from === selectedNode.id)
    : [];

  return (
    <div className="flex h-full flex-col bg-zinc-50 dark:bg-[#09090b]">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white px-4 py-2 dark:border-zinc-800 dark:bg-[#111115]">
        <div className="flex items-center gap-2.5">
          <Network className="h-4 w-4 text-indigo-400" />
          <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
            Live Architecture Diagram
          </span>
          <span className="rounded-full bg-indigo-500/10 px-2 py-0.5 text-[10px] font-medium text-indigo-400">
            {graph.metrics.fileCount} files · {graph.metrics.internalEdgeCount} imports
          </span>
          {isRefreshing ? (
            <span className="inline-flex items-center gap-1 text-[10px] text-amber-400">
              <RefreshCw className="h-3 w-3 animate-spin" />
              Analyzing...
            </span>
          ) : (
            <span className="hidden text-[10px] text-emerald-500 sm:inline">
              Static analysis synced
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter nodes..."
              className="w-28 rounded-lg border border-zinc-200 bg-zinc-50 py-1 pl-6 pr-2 text-[11px] outline-none focus:border-indigo-500 sm:w-36 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setGraph(analyzeWorkspaceArchitecture(activeRoom.files));
              requestAnimationFrame(fitToViewport);
            }}
            title="Re-analyze workspace & fit view"
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3 w-3 ${isRefreshing ? 'animate-spin' : ''}`} />
            Sync
          </button>

          <button
            type="button"
            onClick={() => setShowExternal((s) => !s)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
              showExternal
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-500'
                : 'border-zinc-300 text-zinc-500 dark:border-zinc-700 dark:text-zinc-400'
            }`}
          >
            <Package className="h-3 w-3" />
            Packages
          </button>

          <div className="flex items-center rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.35, Number((z - 0.15).toFixed(2))))}
              title="Zoom out"
              className="rounded p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              <ZoomOut className="h-3.5 w-3.5" />
            </button>
            <span className="px-1.5 font-mono text-[10px] text-zinc-500">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
              title="Zoom in"
              className="rounded p-1 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              <ZoomIn className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={fitToViewport}
              title="Fit diagram to screen"
              className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              <Maximize2 className="h-3 w-3" />
              Fit
            </button>
          </div>

          <button
            type="button"
            onClick={handleExportSvg}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Download className="h-3 w-3" />
            SVG
          </button>
          <button
            type="button"
            onClick={handleExportPng}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <ImageIcon className="h-3 w-3" />
            PNG
          </button>
        </div>
      </div>

      {/* Canvas + Inspector */}
      <div className="grid min-h-0 flex-1 lg:grid-cols-[1fr_270px]">
        <div
          ref={viewportRef}
          className={`relative min-h-[360px] overflow-hidden bg-[#09090b] ${
            dragging ? 'cursor-grabbing' : 'cursor-grab'
          }`}
          onWheel={(e) => {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            setZoom((z) => Math.min(2.2, Math.max(0.35, Number((z + delta).toFixed(2)))));
          }}
          onMouseDown={(e) => {
            if ((e.target as HTMLElement).closest('[data-node-card="true"]')) return;
            setDragging(true);
            dragOrigin.current = {
              x: e.clientX,
              y: e.clientY,
              panX: pan.x,
              panY: pan.y,
            };
          }}
          onMouseMove={(e) => {
            if (!dragging || !dragOrigin.current) return;
            setPan({
              x: dragOrigin.current.panX + (e.clientX - dragOrigin.current.x),
              y: dragOrigin.current.panY + (e.clientY - dragOrigin.current.y),
            });
          }}
          onMouseUp={() => {
            setDragging(false);
            dragOrigin.current = null;
          }}
          onMouseLeave={() => {
            setDragging(false);
            dragOrigin.current = null;
          }}
        >
          <svg
            ref={svgRef}
            className="h-full w-full select-none"
            style={{ backgroundColor: '#09090b' }}
          >
            <defs>
              <marker
                id="arrow-import"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#818cf8" />
              </marker>
              <marker
                id="arrow-asset"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#34d399" />
              </marker>
              <marker
                id="arrow-package"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#f59e0b" />
              </marker>
            </defs>

            <g
              data-canvas-group="true"
              transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}
            >
              {/* Layer Column Headers */}
              {layout.activeLayers.map((layer, idx) => (
                <g key={layer} transform={`translate(${idx * layout.colWidth + 20}, 16)`}>
                  <text
                    x="0"
                    y="16"
                    fill="#a1a1aa"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="Inter, system-ui, sans-serif"
                  >
                    {LAYER_LABELS[layer].toUpperCase()}
                  </text>
                </g>
              ))}

              {/* Edges */}
              {visibleEdges.map((edge) => {
                const fromBox = layout.positioned.get(edge.from);
                const toBox = layout.positioned.get(edge.to);
                if (!fromBox || !toBox) return null;

                const startX = fromBox.x + fromBox.w;
                const startY = fromBox.y + fromBox.h / 2;
                const endX = toBox.x;
                const endY = toBox.y + toBox.h / 2;
                const dx = Math.max(40, Math.abs(endX - startX) * 0.45);
                const d = `M ${startX} ${startY} C ${startX + dx} ${startY}, ${endX - dx} ${endY}, ${endX} ${endY}`;

                const isHighlighted = hoveredEdge
                  ? hoveredEdge.id === edge.id
                  : !focusNodeId ||
                    edge.from === focusNodeId ||
                    edge.to === focusNodeId;
                const stroke =
                  edge.kind === 'package'
                    ? '#f59e0b'
                    : edge.kind === 'asset'
                      ? '#34d399'
                      : '#818cf8';
                const marker =
                  edge.kind === 'package'
                    ? 'url(#arrow-package)'
                    : edge.kind === 'asset'
                      ? 'url(#arrow-asset)'
                      : 'url(#arrow-import)';

                return (
                  <g
                    key={edge.id}
                    onMouseEnter={() => setHoveredEdgeId(edge.id)}
                    onMouseLeave={() => setHoveredEdgeId(null)}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      setSelectedNodeId(edge.from);
                    }}
                    style={{ cursor: 'pointer' }}
                  >
                    <path d={d} fill="none" stroke="transparent" strokeWidth={12} />
                    <path
                      d={d}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={isHighlighted ? 2.2 : 1.2}
                      strokeOpacity={isHighlighted ? 0.9 : 0.14}
                      markerEnd={marker}
                    />
                  </g>
                );
              })}

              {/* Nodes */}
              {Array.from(layout.positioned.values()).map(({ node, x, y, w, h }) => {
                const colors = LAYER_COLORS[node.layer];
                const isSelected = selectedNodeId === node.id;
                const isHovered = hoveredNodeId === node.id;
                const dimmed =
                  (focusNodeId || hoveredEdge) && !connectedNodeIds.has(node.id);
                const deg = nodeDegrees.get(node.id) ?? { in: 0, out: 0 };

                return (
                  <g
                    key={node.id}
                    data-node-card="true"
                    transform={`translate(${x}, ${y})`}
                    opacity={dimmed ? 0.25 : 1}
                    style={{ cursor: 'pointer' }}
                    onMouseEnter={() => setHoveredNodeId(node.id)}
                    onMouseLeave={() => setHoveredNodeId(null)}
                    onClick={() =>
                      setSelectedNodeId((cur) => (cur === node.id ? null : node.id))
                    }
                    onDoubleClick={() => {
                      if (node.kind === 'file') openCodeFile(node.path);
                    }}
                  >
                    <rect
                      width={w}
                      height={h}
                      rx={10}
                      fill={colors.fill}
                      stroke={isSelected || isHovered ? '#ffffff' : colors.stroke}
                      strokeWidth={isSelected ? 2.5 : isHovered ? 2 : 1.4}
                    />
                    <text
                      x={12}
                      y={22}
                      fill="#f4f4f5"
                      fontSize="12"
                      fontWeight="600"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {node.label.length > 22
                        ? `${node.label.slice(0, 20)}..`
                        : node.label}
                    </text>
                    <text
                      x={12}
                      y={40}
                      fill={colors.badge}
                      fontSize="10"
                      fontFamily="Inter, system-ui, sans-serif"
                    >
                      {node.kind === 'external'
                        ? 'external package'
                        : `${node.language} · ${node.lines}L`}
                    </text>
                    <text
                      x={12}
                      y={55}
                      fill="#a1a1aa"
                      fontSize="9"
                      fontFamily="JetBrains Mono, monospace"
                    >
                      {`in:${deg.in}  out:${deg.out}${node.exports.length > 0 ? `  exp:${node.exports.length}` : ''}`}
                    </text>
                  </g>
                );
              })}
            </g>
          </svg>

          {/* Interactive Legend & Live Hover Tooltip */}
          <div className="pointer-events-none absolute bottom-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2">
            <div className="pointer-events-auto flex flex-wrap items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950/90 px-2.5 py-1.5 text-[10px] backdrop-blur">
              {(
                [
                  { kind: 'import', label: 'JS/PY Imports', color: 'bg-indigo-400 text-indigo-300' },
                  { kind: 'asset', label: 'HTML/CSS Assets', color: 'bg-emerald-400 text-emerald-300' },
                  { kind: 'package', label: 'Packages', color: 'bg-amber-400 text-amber-300' },
                ] as const
              ).map((item) => (
                <button
                  key={item.kind}
                  type="button"
                  onClick={() =>
                    setShowEdgeKinds((prev) => ({ ...prev, [item.kind]: !prev[item.kind] }))
                  }
                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 transition ${
                    showEdgeKinds[item.kind] ? 'opacity-100' : 'opacity-40 line-through'
                  }`}
                >
                  <span className={`h-2 w-2 rounded-full ${item.color.split(' ')[0]}`} />
                  <span className={item.color.split(' ')[1]}>{item.label}</span>
                </button>
              ))}
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950/90 px-2.5 py-1.5 font-mono text-[10px] text-zinc-300 backdrop-blur">
              {hoveredEdge
                ? `${hoveredEdge.from} → ${hoveredEdge.to.replace(/^pkg:/, '')} (${hoveredEdge.kind}: ${hoveredEdge.rawSpecifier})`
                : hoveredNodeId
                  ? `${hoveredNodeId} · Click to inspect · Double-click to edit`
                  : 'Drag to pan · Scroll to zoom · Click node to highlight paths'}
            </div>
          </div>
        </div>

        {/* Right Inspector Panel */}
        <aside className="flex flex-col border-t border-zinc-200 bg-white p-4 text-xs lg:border-l lg:border-t-0 dark:border-zinc-800 dark:bg-[#111115]">
          {selectedNode ? (
            <div className="space-y-4 overflow-y-auto">
              <div>
                <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-indigo-400">
                  {LAYER_LABELS[selectedNode.layer]}
                </span>
                <h3 className="mt-2 break-all font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {selectedNode.path}
                </h3>
                {selectedNode.kind === 'file' && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => openCodeFile(selectedNode.path)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-indigo-500"
                    >
                      <FileCode2 className="h-3.5 w-3.5" />
                      Open Code
                    </button>
                    {onAskArchitect && (
                      <button
                        type="button"
                        onClick={() => onAskArchitect(selectedNode.path)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-[11px] font-medium text-indigo-400 hover:bg-indigo-500/20"
                      >
                        <Bot className="h-3.5 w-3.5" />
                        Ask Architect AI
                      </button>
                    )}
                  </div>
                )}
              </div>

              {selectedNode.exports.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Exports ({selectedNode.exports.length})
                  </h4>
                  <div className="flex flex-wrap gap-1">
                    {selectedNode.exports.map((sym) => (
                      <span
                        key={sym}
                        className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                      >
                        {sym}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Depends On ({outgoingEdges.length})
                </h4>
                {outgoingEdges.length === 0 ? (
                  <p className="text-[11px] text-zinc-500">No outgoing imports.</p>
                ) : (
                  <div className="space-y-1">
                    {outgoingEdges.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => setSelectedNodeId(e.to)}
                        className="block w-full truncate rounded bg-zinc-100 px-2 py-1 text-left font-mono text-[11px] text-indigo-500 hover:bg-indigo-500/15 dark:bg-zinc-900 dark:text-indigo-300"
                      >
                        → {e.to.replace(/^pkg:/, '')}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Imported By ({incomingEdges.length})
                </h4>
                {incomingEdges.length === 0 ? (
                  <p className="text-[11px] text-zinc-500">No incoming imports.</p>
                ) : (
                  <div className="space-y-1">
                    {incomingEdges.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        onClick={() => setSelectedNodeId(e.from)}
                        className="block w-full truncate rounded bg-zinc-100 px-2 py-1 text-left font-mono text-[11px] text-emerald-500 hover:bg-emerald-500/15 dark:bg-zinc-900 dark:text-emerald-400"
                      >
                        ← {e.from}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4 overflow-y-auto">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                  Static Graph Summary
                </h3>
                <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                  Click any node on the canvas to inspect its exports and import relationships, or drag to pan.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-800">
                  <div className="text-[10px] text-zinc-400">Modules</div>
                  <div className="text-lg font-bold">{graph.metrics.fileCount}</div>
                </div>
                <div className="rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-800">
                  <div className="text-[10px] text-zinc-400">Internal Edges</div>
                  <div className="text-lg font-bold">{graph.metrics.internalEdgeCount}</div>
                </div>
              </div>

              {graph.metrics.circularPairs.length > 0 && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-[11px] text-rose-400">
                  <div className="flex items-center gap-1 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Circular Imports ({graph.metrics.circularPairs.length})
                  </div>
                  {graph.metrics.circularPairs.map(([a, b], i) => (
                    <div key={i} className="mt-1 font-mono text-[10px]">
                      {a} ↔ {b}
                    </div>
                  ))}
                </div>
              )}

              {graph.metrics.orphanFiles.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Unreferenced Files ({graph.metrics.orphanFiles.length})
                  </h4>
                  <div className="space-y-1">
                    {graph.metrics.orphanFiles.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setSelectedNodeId(f)}
                        className="block w-full truncate rounded bg-zinc-100 px-2 py-1 text-left font-mono text-[10px] text-zinc-600 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300"
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
