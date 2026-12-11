export type RoomRole = 'owner' | 'editor' | 'viewer';

export type WorkspaceTab =
  | 'code'
  | 'preview'
  | 'architecture'
  | 'documents'
  | 'presentations';

export type AgentId =
  | 'coding'
  | 'research'
  | 'documentation'
  | 'presentation'
  | 'architect';

export type ConnectionState =
  | 'local'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

export type TemplateId =
  | 'react-web'
  | 'node-api'
  | 'python-ml'
  | 'blank';

export interface WorkspaceFile {
  path: string;
  content: string;
  language: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface RoomMember {
  id: string;
  displayName: string;
  role: RoomRole;
  color: string;
  online: boolean;
  activeFile?: string;
  lastSeenAt: string;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  createdAt: string;
}

export interface AgentCitation {
  title: string;
  url: string;
  snippet?: string;
}

export interface ResearchAttachment {
  name: string;
  content: string;
}

export interface ResearchFindings {
  sourcedFacts: Array<{
    claim: string;
    sourceIndex: number;
  }>;
  generatedExplanation: string;
}

export interface DocumentDraftProposal {
  id: string;
  title: string;
  kind: 'readme' | 'srs' | 'report' | 'notes';
  filePath: string;
  content: string;
  sourceFiles: string[];
  status: 'pending' | 'saved';
}

export interface DeckDraftProposal {
  id: string;
  title: string;
  subtitle: string;
  slides: PresentationSlide[];
  sourceFiles: string[];
  status: 'pending' | 'applied';
}

export interface FileEditProposal {
  path: string;
  action: 'create' | 'update' | 'delete';
  summary: string;
  proposedContent?: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  filesUsed?: string[];
  citations?: AgentCitation[];
  research?: ResearchFindings;
  documentDraft?: DocumentDraftProposal;
  deckDraft?: DeckDraftProposal;
  proposals?: FileEditProposal[];
  status?: 'ok' | 'error' | 'unconfigured';
  errorMessage?: string;
}

export interface AgentConversation {
  id: string;
  agentId: AgentId;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: AgentMessage[];
}

export interface ProjectDocument {
  id: string;
  title: string;
  kind: 'readme' | 'srs' | 'report' | 'notes';
  filePath: string;
  content: string;
  updatedAt: string;
  sourceFiles: string[];
}

export interface PresentationSlide {
  id: string;
  title: string;
  subtitle?: string;
  bullets: string[];
  speakerNotes?: string;
  codeHighlight?: string;
}

export interface PresentationDeck {
  id: string;
  title: string;
  subtitle: string;
  updatedAt: string;
  slides: PresentationSlide[];
}

export interface RoomAccessSettings {
  inviteEnabled: boolean;
  defaultJoinRole: 'editor' | 'viewer';
  inviteToken: string;
}

export interface RoomSummary {
  id: string;
  name: string;
  description: string;
  template: TemplateId;
  createdAt: string;
  updatedAt: string;
  memberCount: number;
  myRole: RoomRole;
  fileCount: number;
}

export interface RoomSessionCredentials {
  roomId: string;
  memberId: string;
  memberToken: string;
  role: RoomRole;
  displayName: string;
}

export interface CreateRoomRequest {
  name: string;
  description: string;
  template: TemplateId;
  displayName: string;
  files: Record<string, WorkspaceFile>;
  openTabs: string[];
  activeFile: string | null;
  documents: ProjectDocument[];
  deck: PresentationDeck;
}

export interface JoinRoomRequest {
  inviteToken?: string;
  memberToken?: string;
  displayName: string;
}

export interface RoomSnapshotResponse {
  room: WorkspaceRoom;
  session: RoomSessionCredentials;
}

export interface AiStatusResponse {
  serverConfigured: boolean;
  model: string;
}

export interface AgentChatRequest {
  conversationId?: string;
  prompt: string;
  activeFile?: string | null;
  attachments?: ResearchAttachment[];
  docKind?: 'readme' | 'srs' | 'report' | 'notes';
}

export interface AgentChatResponse {
  conversation: AgentConversation;
  assistantMessage: AgentMessage;
}

export interface ResolveProposalRequest {
  conversationId: string;
  messageId: string;
  proposalIndex: number;
  decision: 'approve' | 'reject';
}

export interface ResolveProposalResponse {
  conversation: AgentConversation;
  appliedPath?: string;
  appliedPaths?: string[];
}

export * from './architectureAnalyzer.js';

export interface WorkspaceRoom {
  id: string;
  name: string;
  description: string;
  template: TemplateId;
  createdAt: string;
  updatedAt: string;
  access: RoomAccessSettings;
  files: Record<string, WorkspaceFile>;
  openTabs: string[];
  activeFile: string | null;
  members: RoomMember[];
  chat: ChatMessage[];
  agentConversations: Record<AgentId, AgentConversation[]>;
  activeConversationIds: Record<AgentId, string>;
  documents: ProjectDocument[];
  deck: PresentationDeck;
}
