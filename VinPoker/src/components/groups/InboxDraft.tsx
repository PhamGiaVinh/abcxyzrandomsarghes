import { useTranslation } from "react-i18next";
import { useAuth } from "@/hooks/useAuth";
import { bookingDraftKey, hasThreadDraft, playerDraftKey } from "@/hooks/useThreadScreen";
import { FEATURES } from "@/lib/featureFlags";
import { readDirectTextIntent } from "@/lib/directTextIntent";
import { pendingGroup } from "@/lib/groupSend";

type Props =
  | { space: "dm"; id: string; peer: string }
  | { space: "group"; id: string }
  | { space: "booking"; chat: { id: string; player_id: string; club_id: string; tournament_id: string;
      status: string; archived_at?: string | null } };

export function InboxDraft(props: Props) {
  const { session, user, loading, isAdmin } = useAuth();
  const { t } = useTranslation();
  if (loading || !session || !user) return null;
  const actor = user.id;
  let key: string;
  if (props.space === "booking") {
    const c = props.chat;
    if (!FEATURES.bookingSendRecovery || c.status !== "open" || c.archived_at) return null;
    key = bookingDraftKey(session, actor, isAdmin, c.player_id !== actor, c.club_id, c.tournament_id, c.id, c.player_id);
  } else {
    key = playerDraftKey(session, actor, props.space, props.space === "dm" ? props.peer : props.id);
  }
  if (!hasThreadDraft(session, key)) return null;
  // An unresolved receipt takes precedence. Never read the journal for rows without a draft.
  try {
    const pending = props.space === "group" ? pendingGroup(actor, props.id)
      : readDirectTextIntent(sessionStorage, actor, props.space === "booking" ? props.chat.id : props.id, props.space);
    if (pending) return null;
  } catch {
    return null;
  }
  return <span className="text-xs font-semibold text-primary [overflow-wrap:anywhere]">{t("workChat.draft")}</span>;
}
