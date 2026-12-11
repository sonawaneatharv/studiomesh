import React, { useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  MessageSquare,
  Pencil,
  RefreshCw,
  Send,
  Shield,
  UserMinus,
  Users,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';

export const TeamPanel: React.FC<{ initialTab?: 'team' | 'access' }> = ({
  initialTab = 'team',
}) => {
  const {
    activeRoom,
    activeSession,
    myRole,
    displayName,
    setDisplayName,
    sendChatMessage,
    updateAccessSettings,
    rotateInviteToken,
    updateMemberRole,
    removeMember,
    connectionState,
  } = useWorkspace();
  const [subTab, setSubTab] = useState<'team' | 'access'>(initialTab);
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(displayName);

  if (!activeRoom) return null;

  const isOwner = myRole === 'owner';
  const inviteUrl = isOwner
    ? `${window.location.origin}/?room=${encodeURIComponent(activeRoom.id)}&token=${encodeURIComponent(activeRoom.access.inviteToken)}`
    : `${window.location.origin}/?room=${encodeURIComponent(activeRoom.id)}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim()) return;
    sendChatMessage(message);
    setMessage('');
  };

  const onlineCount = activeRoom.members.filter((m) => m.online).length;

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center border-b border-zinc-200 dark:border-zinc-800/80">
        <button
          type="button"
          onClick={() => setSubTab('team')}
          className={`flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-medium ${
            subTab === 'team'
              ? 'border-b-2 border-indigo-500 text-zinc-900 dark:text-zinc-100'
              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          Team ({onlineCount}/{activeRoom.members.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('access')}
          className={`flex flex-1 items-center justify-center gap-1.5 py-2.5 text-xs font-medium ${
            subTab === 'access'
              ? 'border-b-2 border-indigo-500 text-zinc-900 dark:text-zinc-100'
              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
          }`}
        >
          <Shield className="h-3.5 w-3.5" />
          Access
        </button>
      </div>

      {subTab === 'team' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {/* Collaborator Presence List */}
          <div className="border-b border-zinc-200 p-3 dark:border-zinc-800/80">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                Collaborators
              </span>
              <span className="rounded-full bg-zinc-200 px-2 py-0.5 text-[10px] font-medium capitalize text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                {connectionState}
              </span>
            </div>
            <div className="max-h-44 space-y-1.5 overflow-y-auto">
              {activeRoom.members.map((member) => {
                const isMe = member.id === activeSession?.memberId;
                return (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-zinc-100/80 px-2.5 py-1.5 dark:bg-zinc-900/80"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: member.online ? '#10b981' : '#71717a',
                      }}
                      title={member.online ? 'Connected' : 'Offline'}
                    />
                    <div className="min-w-0">
                      {isMe && editingName ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (nameDraft.trim()) {
                              setDisplayName(nameDraft.trim());
                            }
                            setEditingName(false);
                          }}
                          className="flex items-center gap-1"
                        >
                          <input
                            autoFocus
                            maxLength={40}
                            value={nameDraft}
                            onChange={(e) => setNameDraft(e.target.value)}
                            onBlur={() => setEditingName(false)}
                            className="w-28 rounded border border-indigo-500 bg-white px-1.5 py-0.5 text-xs text-zinc-900 outline-none dark:bg-zinc-950 dark:text-zinc-100"
                          />
                        </form>
                      ) : (
                        <div className="flex items-center gap-1">
                          <p className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                            {member.displayName}
                          </p>
                          {isMe && (
                            <>
                              <span className="text-[10px] text-zinc-400">(You)</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setNameDraft(member.displayName);
                                  setEditingName(true);
                                }}
                                title="Edit your display name"
                                className="rounded p-0.5 text-zinc-400 hover:text-indigo-400"
                              >
                                <Pencil className="h-2.5 w-2.5" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                      {member.online && member.activeFile ? (
                        <p className="truncate font-mono text-[10px] text-zinc-500">
                          {member.activeFile}
                        </p>
                      ) : (
                        <p className="text-[10px] text-zinc-400">
                          {member.online ? 'Connected' : 'Disconnected'}
                        </p>
                      )}
                    </div>
                  </div>
                  {isOwner && member.role !== 'owner' ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <select
                        value={member.role}
                        aria-label={`Role for ${member.displayName}`}
                        onChange={(e) =>
                          void updateMemberRole(
                            member.id,
                            e.target.value as 'editor' | 'viewer'
                          )
                        }
                        className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium capitalize text-indigo-500 outline-none dark:text-indigo-300"
                      >
                        <option value="editor">editor</option>
                        <option value="viewer">viewer</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void removeMember(member.id)}
                        title={`Remove ${member.displayName}`}
                        aria-label={`Remove ${member.displayName}`}
                        className="rounded p-1 text-zinc-400 hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <UserMinus className="h-3 w-3" />
                      </button>
                    </div>
                  ) : (
                    <span className="ml-2 shrink-0 rounded bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-medium capitalize text-indigo-500 dark:text-indigo-300">
                      {member.role}
                    </span>
                  )}
                </div>
                );
              })}
            </div>
          </div>

          {/* Team Chat */}
          <div className="flex items-center gap-1.5 border-b border-zinc-200 px-3 py-2 dark:border-zinc-800/80">
            <MessageSquare className="h-3.5 w-3.5 text-indigo-400" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Team Chat
            </span>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
            {activeRoom.chat.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-500">
                No messages yet. Say hello to your team!
              </p>
            ) : (
              activeRoom.chat.map((item) => (
                <div key={item.id} className="text-xs">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold" style={{ color: item.senderColor }}>
                      {item.senderName}
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      {new Date(item.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="mt-0.5 rounded-lg bg-zinc-100 px-2.5 py-1.5 text-zinc-800 dark:bg-zinc-900 dark:text-zinc-200">
                    {item.text}
                  </p>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleSend}
            className="border-t border-zinc-200 p-2.5 dark:border-zinc-800/80"
          >
            <div className="flex items-center gap-1.5">
              <input
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Message team..."
                className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
              />
              <button
                type="submit"
                disabled={!message.trim()}
                aria-label="Send team chat message"
                className="rounded-lg bg-indigo-600 p-1.5 text-white hover:bg-indigo-500 disabled:opacity-40"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="flex-1 space-y-4 overflow-y-auto p-3 text-xs">
          <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/70">
            <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100">
              <KeyRound className="h-3.5 w-3.5 text-indigo-400" />
              {isOwner ? 'Room Invite Link' : 'Room Identifier'}
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Room ID:{' '}
              <span className="font-mono text-zinc-700 dark:text-zinc-200">
                {activeRoom.id}
              </span>
            </p>
            <div className="mt-2 flex items-center gap-1.5">
              <input
                readOnly
                value={inviteUrl}
                aria-label="Room invite URL"
                className="min-w-0 flex-1 rounded border border-zinc-300 bg-white px-2 py-1 font-mono text-[10px] text-zinc-700 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
              />
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex shrink-0 items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-indigo-500"
              >
                {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {isOwner ? (
            <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-800 dark:bg-zinc-900/70">
              <label className="flex items-center justify-between">
                <span className="font-medium text-zinc-800 dark:text-zinc-200">
                  Allow invite link joining
                </span>
                <input
                  type="checkbox"
                  checked={activeRoom.access.inviteEnabled}
                  onChange={(e) =>
                    void updateAccessSettings({ inviteEnabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-indigo-600"
                />
              </label>

              <div>
                <label className="mb-1 block font-medium text-zinc-700 dark:text-zinc-300">
                  Default role for invited teammates
                </label>
                <select
                  value={activeRoom.access.defaultJoinRole}
                  onChange={(e) =>
                    void updateAccessSettings({
                      defaultJoinRole: e.target.value as 'editor' | 'viewer',
                    })
                  }
                  className="w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                >
                  <option value="editor">Editor (can edit files & chat)</option>
                  <option value="viewer">Viewer (read-only access)</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => void rotateInviteToken()}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium text-zinc-700 hover:bg-zinc-200/70 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Rotate & Revoke Old Link
              </button>
            </div>
          ) : (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-[11px] text-zinc-500 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-400">
              Invite link settings and rotation are restricted to the room owner.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
