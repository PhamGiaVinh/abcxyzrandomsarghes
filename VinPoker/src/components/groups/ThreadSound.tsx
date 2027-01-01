import { useSyncExternalStore } from "react";
import { Bell, BellOff } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { isQuiet, threadSoundEnabled, toggleQuiet, type ThreadScope } from "@/lib/threadSound";

function subscribe(change: () => void) {
  window.addEventListener("storage", change);
  window.addEventListener("vbacker:quiet", change);
  return () => {
    window.removeEventListener("storage", change);
    window.removeEventListener("vbacker:quiet", change);
  };
}

export function ThreadSound(props: ThreadScope) {
  if (!threadSoundEnabled()) return null;
  return <SoundButton {...props} />;
}

function SoundButton(thread: ThreadScope) {
  const { t } = useTranslation();
  const quiet = useSyncExternalStore(subscribe, () => isQuiet(thread), () => false);
  const label = t(quiet ? "threadSound.enable" : "threadSound.mute");
  const Icon = quiet ? BellOff : Bell;
  return <button type="button" aria-label={label} title={label}
    className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-2 rounded-lg text-sm hover:bg-muted"
    onClick={() => {
      try { toggleQuiet(thread); }
      catch { toast.error(t("threadSound.failed")); }
    }}>
    <Icon className="size-4" aria-hidden />
    {thread.space === "group" && label}
  </button>;
}
