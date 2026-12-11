import type {
  AgentConversation,
  AgentId,
  PresentationDeck,
  ProjectDocument,
  TemplateId,
  WorkspaceFile,
} from '../../../shared/src/index.ts';

export interface ProjectTemplate {
  id: TemplateId;
  name: string;
  tagline: string;
  stack: string[];
  accentColor: string;
  files: Record<string, WorkspaceFile>;
  defaultOpenTabs: string[];
  defaultActiveFile: string | null;
  documents: ProjectDocument[];
  deck: PresentationDeck;
}

const now = () => new Date().toISOString();

function makeFile(path: string, language: string, content: string): WorkspaceFile {
  return {
    path,
    language,
    content,
    updatedAt: now(),
    updatedBy: 'Template',
  };
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'react-web',
    name: 'CampusPulse Web App',
    tagline: 'Interactive student project dashboard with live preview, modular components, and CSS.',
    stack: ['HTML5', 'CSS3', 'TypeScript', 'Modular JS'],
    accentColor: 'from-indigo-500 to-violet-500',
    defaultOpenTabs: ['src/app.js', 'index.html', 'src/styles.css'],
    defaultActiveFile: 'src/app.js',
    files: {
      'package.json': makeFile(
        'package.json',
        'json',
        `{
  "name": "campuspulse-web",
  "version": "1.0.0",
  "description": "Student campus event & study group tracker",
  "scripts": {
    "dev": "vite",
    "build": "vite build"
  },
  "dependencies": {
    "lucide-icons": "^0.4.0"
  }
}
`
      ),
      'index.html': makeFile(
        'index.html',
        'html',
        `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>CampusPulse — Study Group Finder</title>
    <link rel="stylesheet" href="src/styles.css" />
  </head>
  <body>
    <main class="shell">
      <header class="hero">
        <span class="badge">Live Student Demo</span>
        <h1>CampusPulse Study Tracker</h1>
        <p>Coordinate sprint tasks, study sessions, and lab deadlines in real time.</p>
      </header>
      <section id="app-root" class="grid"></section>
    </main>
    <script type="module" src="src/app.js"></script>
  </body>
</html>
`
      ),
      'src/styles.css': makeFile(
        'src/styles.css',
        'css',
        `:root {
  color-scheme: dark;
  font-family: Inter, system-ui, sans-serif;
}

body {
  margin: 0;
  min-height: 100vh;
  background: radial-gradient(circle at top, #1e1b4b 0%, #09090b 65%);
  color: #f4f4f5;
}

.shell {
  max-width: 880px;
  margin: 0 auto;
  padding: 2.5rem 1.25rem;
}

.hero {
  margin-bottom: 2rem;
}

.badge {
  display: inline-block;
  padding: 0.25rem 0.65rem;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 600;
  background: rgba(99, 102, 241, 0.2);
  color: #a5b4fc;
  border: 1px solid rgba(129, 140, 248, 0.35);
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 1rem;
}

.card {
  background: rgba(24, 24, 27, 0.85);
  border: 1px solid rgba(63, 63, 70, 0.7);
  border-radius: 14px;
  padding: 1.1rem;
}

.card h3 {
  margin: 0 0 0.4rem;
  font-size: 1rem;
}

.card p {
  margin: 0;
  color: #a1a1aa;
  font-size: 0.875rem;
}
`
      ),
      'src/data/sessions.js': makeFile(
        'src/data/sessions.js',
        'javascript',
        `export const studySessions = [
  {
    id: 'os-lab',
    title: 'Operating Systems Lab 4',
    lead: 'Aarav',
    time: 'Today · 5:30 PM',
    status: 'Active',
  },
  {
    id: 'dbms-er',
    title: 'DBMS Schema Normalization',
    lead: 'Meera',
    time: 'Tomorrow · 11:00 AM',
    status: 'Scheduled',
  },
  {
    id: 'ml-eval',
    title: 'ML Capstone Model Review',
    lead: 'Rohan',
    time: 'Fri · 4:00 PM',
    status: 'Review',
  },
];
`
      ),
      'src/components/sessionCard.js': makeFile(
        'src/components/sessionCard.js',
        'javascript',
        `export function renderSessionCard(session) {
  const card = document.createElement('article');
  card.className = 'card';
  card.innerHTML = \`
    <h3>\${session.title}</h3>
    <p>Lead: \${session.lead} · \${session.time}</p>
    <p style="margin-top: 0.6rem; color: #818cf8; font-weight: 600;">\${session.status}</p>
  \`;
  return card;
}
`
      ),
      'src/app.js': makeFile(
        'src/app.js',
        'javascript',
        `import { studySessions } from './data/sessions.js';
import { renderSessionCard } from './components/sessionCard.js';

export function mountApp() {
  const root = document.getElementById('app-root');
  if (!root) return;
  root.innerHTML = '';
  studySessions.forEach((session) => {
    root.appendChild(renderSessionCard(session));
  });
}

mountApp();
`
      ),
      'README.md': makeFile(
        'README.md',
        'markdown',
        `# CampusPulse Web App

A collaborative student study group & milestone tracker built for semester team projects.

## Modules
- \`index.html\` — Entry document shell
- \`src/app.js\` — App bootstrapper
- \`src/data/sessions.js\` — Sample session dataset
- \`src/components/sessionCard.js\` — Reusable card renderer
`
      ),
    },
    documents: [
      {
        id: 'doc-readme',
        title: 'Project README',
        kind: 'readme',
        filePath: 'README.md',
        content: `# CampusPulse Web App\n\nA collaborative student study group & milestone tracker built for semester team projects.\n\n## Core Files\n- \`index.html\`\n- \`src/app.js\`\n- \`src/data/sessions.js\`\n- \`src/components/sessionCard.js\``,
        updatedAt: now(),
        sourceFiles: ['README.md', 'src/app.js'],
      },
    ],
    deck: {
      id: 'deck-default',
      title: 'CampusPulse — Semester Project Pitch',
      subtitle: 'Draft structure ready for Presentation Agent synthesis',
      updatedAt: now(),
      slides: [
        {
          id: 'slide-1',
          title: 'CampusPulse Study Tracker',
          subtitle: 'Coordinating student study groups and lab sprints',
          bullets: [
            'Built collaboratively in StudioMesh',
            'Modular ES module architecture',
            'Zero-config live preview & static architecture mapping',
          ],
          speakerNotes: 'Introduce the team problem statement and why real-time coordination matters.',
        },
        {
          id: 'slide-2',
          title: 'Module Architecture',
          subtitle: 'Clean separation between data, view components, and bootstrapper',
          bullets: [
            'src/data/sessions.js supplies typed session records',
            'src/components/sessionCard.js renders accessible cards',
            'src/app.js coordinates DOM mounting',
          ],
          codeHighlight: 'src/app.js',
        },
      ],
    },
  },
  {
    id: 'node-api',
    name: 'StudySync REST API',
    tagline: 'Modular TypeScript API service with routes, controllers, and validation.',
    stack: ['TypeScript', 'Express', 'REST'],
    accentColor: 'from-emerald-500 to-teal-500',
    defaultOpenTabs: ['src/server.ts', 'src/routes/tasks.ts'],
    defaultActiveFile: 'src/server.ts',
    files: {
      'package.json': makeFile(
        'package.json',
        'json',
        `{
  "name": "studysync-api",
  "version": "1.0.0",
  "type": "module",
  "dependencies": {
    "express": "^4.21.2"
  }
}
`
      ),
      'src/types/task.ts': makeFile(
        'src/types/task.ts',
        'typescript',
        `export interface StudyTask {
  id: string;
  title: string;
  assignee: string;
  completed: boolean;
}
`
      ),
      'src/services/taskStore.ts': makeFile(
        'src/services/taskStore.ts',
        'typescript',
        `import type { StudyTask } from '../types/task.js';

const tasks: StudyTask[] = [
  { id: 't1', title: 'Draft SRS Section 3', assignee: 'Neha', completed: true },
  { id: 't2', title: 'Implement WebSocket sync', assignee: 'Kabir', completed: false },
];

export function listTasks(): StudyTask[] {
  return tasks;
}
`
      ),
      'src/routes/tasks.ts': makeFile(
        'src/routes/tasks.ts',
        'typescript',
        `import { Router } from 'express';
import { listTasks } from '../services/taskStore.js';

export const tasksRouter = Router();

tasksRouter.get('/', (_req, res) => {
  res.json({ items: listTasks() });
});
`
      ),
      'src/server.ts': makeFile(
        'src/server.ts',
        'typescript',
        `import express from 'express';
import { tasksRouter } from './routes/tasks.js';

const app = express();
app.use(express.json());
app.use('/api/tasks', tasksRouter);

app.listen(3001, () => {
  console.log('StudySync API running on port 3001');
});
`
      ),
    },
    documents: [],
    deck: {
      id: 'deck-api',
      title: 'StudySync REST API Overview',
      subtitle: 'Architecture & Endpoint Summary',
      updatedAt: now(),
      slides: [
        {
          id: 'slide-api-1',
          title: 'StudySync Backend Service',
          subtitle: 'TypeScript + Express modular router design',
          bullets: [
            'Typed domain contracts in src/types/task.ts',
            'In-memory store abstraction in src/services/taskStore.ts',
            'Route isolation via Express Router',
          ],
        },
      ],
    },
  },
  {
    id: 'python-ml',
    name: 'GradeLens ML Pipeline',
    tagline: 'Python data preprocessing, feature extraction, and evaluation workflow.',
    stack: ['Python 3.13', 'Pipeline', 'Data Science'],
    accentColor: 'from-amber-500 to-orange-500',
    defaultOpenTabs: ['src/pipeline.py', 'src/metrics.py'],
    defaultActiveFile: 'src/pipeline.py',
    files: {
      'requirements.txt': makeFile(
        'requirements.txt',
        'plaintext',
        `numpy>=2.0.0\npandas>=2.2.0\nscikit-learn>=1.5.0\n`
      ),
      'src/metrics.py': makeFile(
        'src/metrics.py',
        'python',
        `def accuracy_score(y_true: list[int], y_pred: list[int]) -> float:
    if not y_true:
        return 0.0
    correct = sum(1 for a, b in zip(y_true, y_pred) if a == b)
    return correct / len(y_true)
`
      ),
      'src/pipeline.py': makeFile(
        'src/pipeline.py',
        'python',
        `from metrics import accuracy_score


def run_evaluation() -> None:
    expected = [1, 0, 1, 1, 0]
    predicted = [1, 0, 1, 0, 0]
    score = accuracy_score(expected, predicted)
    print(f"Baseline validation accuracy: {score:.2%}")


if __name__ == "__main__":
    run_evaluation()
`
      ),
    },
    documents: [],
    deck: {
      id: 'deck-ml',
      title: 'GradeLens ML Pipeline',
      subtitle: 'Model Evaluation & Experiment Summary',
      updatedAt: now(),
      slides: [
        {
          id: 'slide-ml-1',
          title: 'GradeLens Evaluation Pipeline',
          subtitle: 'Reproducible Python metrics module',
          bullets: [
            'Modular metric helpers in src/metrics.py',
            'Deterministic baseline runner in src/pipeline.py',
          ],
        },
      ],
    },
  },
  {
    id: 'blank',
    name: 'Blank Workspace',
    tagline: 'Start from a clean slate and add files or import code with your team.',
    stack: ['Custom'],
    accentColor: 'from-zinc-500 to-zinc-600',
    defaultOpenTabs: ['README.md'],
    defaultActiveFile: 'README.md',
    files: {
      'README.md': makeFile(
        'README.md',
        'markdown',
        `# New Collaborative Workspace\n\nStart adding files from the Explorer on the left, or invite teammates using the Share button.\n`
      ),
    },
    documents: [],
    deck: {
      id: 'deck-blank',
      title: 'Project Presentation',
      subtitle: 'Empty deck — generate slides once your codebase grows',
      updatedAt: now(),
      slides: [],
    },
  },
];

export function createEmptyAgentConversations(): Record<AgentId, AgentConversation[]> {
  const timestamp = now();
  const agents: { id: AgentId; title: string }[] = [
    { id: 'coding', title: 'Coding Session 1' },
    { id: 'research', title: 'Research Session 1' },
    { id: 'documentation', title: 'Docs Draft 1' },
    { id: 'presentation', title: 'Slide Deck 1' },
    { id: 'architect', title: 'Architecture Review 1' },
  ];

  const record = {} as Record<AgentId, AgentConversation[]>;
  for (const agent of agents) {
    record[agent.id] = [
      {
        id: `${agent.id}-conv-1`,
        agentId: agent.id,
        title: agent.title,
        createdAt: timestamp,
        updatedAt: timestamp,
        messages: [],
      },
    ];
  }
  return record;
}

export function createDefaultActiveConversationIds(
  conversations: Record<AgentId, AgentConversation[]>
): Record<AgentId, string> {
  return {
    coding: conversations.coding[0].id,
    research: conversations.research[0].id,
    documentation: conversations.documentation[0].id,
    presentation: conversations.presentation[0].id,
    architect: conversations.architect[0].id,
  };
}
