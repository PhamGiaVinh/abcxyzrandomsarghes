import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ImageIcon, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useBookingSeen } from "@/hooks/useBookingSeen";
import { supabase } from "@/integrations/supabase/client";
import { CHAT_ATTACHMENT_BUCKET, privateChatAttachmentPath, privateChatAttachmentReference } from "@/lib/chatAttachment";

type Scope = { actor: string; club: string; chat: string; message: string; incoming: boolean; onDenied?: () => void };

export function BookingSupportImage(props: Scope) {
  return <ScopedImage key={JSON.stringify([props.actor,props.club,props.chat,props.message])} {...props}/>;
}

function ScopedImage(props: Scope) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("offline", close);
    window.addEventListener("pagehide", close);
    document.addEventListener("visibilitychange", close);
    return () => {
      window.removeEventListener("offline", close);
      window.removeEventListener("pagehide", close);
      document.removeEventListener("visibilitychange", close);
    };
  }, [open]);
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <Button variant="outline" className="min-h-11 max-w-full gap-2 whitespace-normal text-foreground">
        <ImageIcon aria-hidden className="size-4 shrink-0"/>{t("supportImage.open")}
      </Button>
    </DialogTrigger>
    <DialogContent className="max-h-[92dvh] w-[94vw] max-w-xl overflow-y-auto rounded-xl p-4">
      <DialogTitle className="flex items-center gap-2 pe-7 text-base">
        <ShieldCheck aria-hidden className="size-5 shrink-0 text-primary"/>{t("supportImage.title")}
      </DialogTitle>
      <DialogDescription>{t("supportImage.hint")}</DialogDescription>
      {open && <AuthorizedImage {...props}/>}
    </DialogContent>
  </Dialog>;
}

function AuthorizedImage({actor, club, chat, message, incoming, onDenied}: Scope) {
  const { t } = useTranslation();
  const [image, setImage] = useState<{url:string; ids:string[]}>();
  const [failed, setFailed] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const denied = useRef(onDenied);
  useLayoutEffect(() => { denied.current = onDenied; }, [onDenied]);
  const [decoded, setDecoded] = useState(false);
  useBookingSeen(container,actor,club,decoded && incoming && image ? chat : undefined,image?.ids ?? [],()=>{
    setImage(undefined);setDecoded(false);setFailed(true);
    onDenied?.();
  });

  useEffect(() => {
    if (failed) return;
    const controller = new AbortController();
    const signal = controller.signal;
    let url: string | undefined;
    let timer: number | undefined;
    let deadline: number | undefined;
    const dispose = () => {
      controller.abort();
      window.clearTimeout(timer);
      window.clearTimeout(deadline);
      if (url) URL.revokeObjectURL(url);
      url = undefined;
    };
    const fail = () => {
      if (signal.aborted) return;
      dispose();
      setImage(undefined);
      setDecoded(false);
      setFailed(true);
    };
    let initialPath: string | undefined;
    const authorizedPath = async () => {
      if (signal.aborted || !navigator.onLine || document.visibilityState !== "visible") return;
      const {data, error, status} = await supabase.rpc("booking_support_image_v1" as never, {
        p_actor:actor, p_club:club, p_chat:chat, p_message:message,
      } as never).abortSignal(signal);
      if (signal.aborted) return;
      if (status === 403 || error?.code === "42501") {
        fail();
        denied.current?.();
        return;
      }
      if (error || typeof data !== "string" || !navigator.onLine || document.visibilityState !== "visible") return;
      return privateChatAttachmentPath(privateChatAttachmentReference(data), {kind:"booking", id:chat});
    };
    const verify = async () => {
      deadline = window.setTimeout(fail, 10000);
      try {
        const path = await authorizedPath();
        if (!path || (initialPath && initialPath !== path)) return fail();
        if (!url) {
          initialPath = path;
          const file = await supabase.storage.from(CHAT_ATTACHMENT_BUCKET)
            .download(path, {}, { signal, cache:"no-store" });
          if (signal.aborted) return;
          if (file.error || !file.data || !file.data.size || file.data.size > 10485760 ||
              !["image/jpeg","image/png"].includes(file.data.type)) return fail();
          // A claim or access grant can change while Storage streams the image.
          if (await authorizedPath() !== path || signal.aborted) return fail();
          url = URL.createObjectURL(file.data);
          setImage({url, ids:[message]});
        }
        window.clearTimeout(deadline);
        timer = window.setTimeout(verify, 10000);
      } catch { fail(); }
    };
    void verify();
    return dispose;
  }, [actor,club,chat,message,failed]);

  if (failed) return <div className="space-y-3">
    <p role="alert" className="text-sm">{t("supportImage.unavailable")}</p>
    <Button variant="outline" onClick={() => setFailed(false)}>{t("chatInbox.retry")}</Button>
  </div>;
  if (!image) return <p role="status">{t("bookingSupport.loading")}</p>;
  return <div ref={container}>
    <img className="max-h-[65dvh] w-full rounded-lg object-contain" src={image.url} alt={t("supportImage.title")}
      data-booking-incoming={decoded && incoming ? message : undefined} onLoad={()=>setDecoded(true)}
      onError={()=>{setImage(undefined);setDecoded(false);setFailed(true);}}/>
  </div>;
}
