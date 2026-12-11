import type { WorkspaceFile } from '../../../shared/src/index.ts';

export interface FileTreeNode {
  name: string;
  path: string;
  type: 'folder' | 'file';
  children?: FileTreeNode[];
  file?: WorkspaceFile;
}

export function generateSecureId(bytes = 12): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function detectLanguageFromPath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? '';
  switch (ext) {
    case 'ts':
    case 'tsx':
      return 'typescript';
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript';
    case 'json':
      return 'json';
    case 'html':
    case 'htm':
      return 'html';
    case 'css':
    case 'scss':
      return 'css';
    case 'py':
      return 'python';
    case 'md':
    case 'markdown':
      return 'markdown';
    case 'yml':
    case 'yaml':
      return 'yaml';
    case 'sql':
      return 'sql';
    case 'sh':
    case 'bash':
      return 'shell';
    default:
      return 'plaintext';
  }
}

export function buildFileTree(files: Record<string, WorkspaceFile>): FileTreeNode[] {
  const root: FileTreeNode[] = [];

  const sortedPaths = Object.keys(files).sort((a, b) => a.localeCompare(b));

  for (const fullPath of sortedPaths) {
    const parts = fullPath.split('/').filter(Boolean);
    let currentLevel = root;
    let accumulatedPath = '';

    parts.forEach((part, index) => {
      accumulatedPath = accumulatedPath ? `${accumulatedPath}/${part}` : part;
      const isFile = index === parts.length - 1;

      let existing = currentLevel.find((node) => node.name === part && node.type === (isFile ? 'file' : 'folder'));
      if (!existing) {
        existing = isFile
          ? {
              name: part,
              path: fullPath,
              type: 'file',
              file: files[fullPath],
            }
          : {
              name: part,
              path: accumulatedPath,
              type: 'folder',
              children: [],
            };
        currentLevel.push(existing);
      }

      if (!isFile && existing.children) {
        currentLevel = existing.children;
      }
    });
  }

  const sortNodes = (nodes: FileTreeNode[]): FileTreeNode[] => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) {
        return a.type === 'folder' ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) {
      if (node.children) {
        sortNodes(node.children);
      }
    }
    return nodes;
  };

  return sortNodes(root);
}
