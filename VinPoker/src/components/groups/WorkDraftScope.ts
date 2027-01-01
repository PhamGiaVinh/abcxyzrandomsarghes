import { createContext, useState } from 'react';
import { sessionReadEpoch } from '@/lib/sessionReadEpoch';

export type Draft = { replyTo?: number; body: string; request: string; state?: 'sending' | 'unknown' };
type Member = { clubId: string; status: string; userId: string | null; staffId?: string; dealerId?: string };

function buffer(identity: string, membership: string | null, club?: string, actor?: string) {
  return { identity, membership, club, actor, drafts: new Map<string, Draft>(), events: new EventTarget() };
}
export const WorkDraftScope = createContext<ReturnType<typeof buffer> | null>(null);

// The portal survives route switches and temporary link errors. Only retain
// unsent chat text and its request ID in memory, never the inbox or task data.
export function useWorkDraftScope(actor: string | undefined, session: { access_token?: string } | null | undefined,
  member: Member | null, unavailable: boolean) {
  const identity = JSON.stringify([actor, sessionReadEpoch(session)]);
  const id = member?.staffId ?? member?.dealerId;
  const membership = actor && session && id && member?.userId === actor && member.status === 'active'
    ? JSON.stringify([member.clubId, id]) : null;
  const [slot, setSlot] = useState(() => buffer(identity, membership, member?.clubId, actor));
  // Forget a confirmed removal, club change or session change before rendering children.
  if (slot.identity !== identity || (!unavailable && slot.membership !== membership)) {
    setSlot(buffer(identity, membership, member?.clubId, actor));
    return null;
  }
  return !unavailable && membership ? slot : null;
}
