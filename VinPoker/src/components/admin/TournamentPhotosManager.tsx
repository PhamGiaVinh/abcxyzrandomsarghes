import { waitForPublicationReceipt } from '@/components/club-media/publicationReceipt';
// MediaCenter "Ảnh giải đấu" tab — a club-scoped media OR floor person picks one of
// THEIR tournaments and uploads public photos that appear in the viewer's Hình ảnh tab.
// Mirrors MediaClubSchedules (compress → storage upload → getPublicUrl → save row).
// Allowed clubs come from the UNION of media_club_ids + floor_club_ids RPCs; writes are
// gated server-side by the tournament_photos / storage RLS (is_club_floor_or_media) —
// this UI is convenience only. floor_club_ids may not be live yet → it degrades to []​.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { compressImage } from "@/lib/compressImage";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Upload, Trash2, Image as ImageIcon } from "lucide-react";
import { toast } from "sonner";
import { sessionReadEpoch } from "@/lib/sessionReadEpoch";
import { observeTrackerContextRead } from "@/lib/tournament/observeTrackerContextRead";
import { isClubMediaPublicationEnabled } from '@/lib/featureFlags';
import { useTranslation } from 'react-i18next';
import { parseClubMediaScope } from '@/components/club-media/contract';
import { readGalleryIntent, saveGalleryIntent, clearGalleryIntent, photoClubIds, verifiedStorageRemoval, type GalleryIntent } from '@/components/club-media/galleryIntent';

interface TourRow { id: string; name: string; status: string; club_id: string }
interface PhotoRow { id: string; tournament_id: string; photo_url: string; storage_path: string | null; created_at: string }

function isPhotoRow(value: unknown): value is PhotoRow {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.id === 'string' && typeof row.tournament_id === 'string'
    && typeof row.photo_url === 'string' && typeof row.created_at === 'string'
    && (row.storage_path === null || typeof row.storage_path === 'string');
}

const MAX_BYTES = 10 * 1024 * 1024; // 10MB per file (pre-compress)
const MAX_PER_TOUR = 100;

export function TournamentPhotosManager() {
  const { user, session } = useAuth();
  if (!user) return null;
  return <ScopedTournamentPhotosManager key={JSON.stringify([user.id, sessionReadEpoch(session)])} userId={user.id} />;
}

function ScopedTournamentPhotosManager({ userId }: { userId: string }) {
  const {t}=useTranslation();
  const [tours, setTours] = useState<TourRow[] | null>(null);
  const [tourId, setTourId] = useState<string>("");
  const [photoRead, setPhotoRead] = useState<{ tourId: string; rows: PhotoRow[]; loading: boolean; error: boolean }>({ tourId: "", rows: [], loading: false, error: false });
  const photoRequest = useRef<{ generation: number; controller?: AbortController }>({ generation: 0 });
  const currentTour = useRef(tourId);
  currentTour.current = tourId;
  const photos = photoRead.tourId === tourId ? photoRead.rows : [];
  const loadingPhotos = Boolean(tourId) && (photoRead.tourId !== tourId || photoRead.loading);
  const photoError = photoRead.tourId === tourId && photoRead.error;
  const [busy, setBusy] = useState(false);
  const [tourError,setTourError]=useState(false),[tourRetry,setTourRetry]=useState(0);
  const mounted = useRef(true);
  const mutation = useRef(false);
  const mutationAbort=useRef(new AbortController());
  const [pending, setPending] = useState<GalleryIntent|null>(null);
  useEffect(()=>{mounted.current=true;mutationAbort.current=new AbortController();return()=>{mounted.current=false;mutationAbort.current.abort();};},[]);
  useEffect(()=>{
    if(!tourId||!isClubMediaPublicationEnabled()){setPending(null);return;}
    try{setPending(readGalleryIntent(sessionStorage,userId,tourId));}catch{setTourError(true);}
  },[tourId,userId]);
  const publishGallery = async (intent:GalleryIntent) => {
    saveGalleryIntent(sessionStorage,userId,intent);
    const {data,error}=await waitForPublicationReceipt(supabase.rpc('publish_club_gallery_photo_v1' as never,{p_tournament_id:intent.tour,p_photo_id:intent.id,p_storage_path:intent.path} as never).abortSignal(mutationAbort.current.signal));
    const row:unknown=data;
    if(error||!isPhotoRow(row)||row.id!==intent.id||row.tournament_id!==intent.tour||row.storage_path!==intent.path)throw new Error('gallery_receipt_unverified');
    clearGalleryIntent(sessionStorage,userId,intent);
  };

  // Tours the current user may manage (club-scoped via media_club_ids ∪ floor_club_ids).
  useEffect(() => {
    let alive = true;
    const abort=new AbortController();setTourError(false);setTours(null);
    (async () => {
      if(isClubMediaPublicationEnabled()){
        try{
          const scope=await observeTrackerContextRead(supabase.rpc('get_my_club_media_scope_v1' as never).abortSignal(abort.signal));
          if(scope.error)throw scope.error;
          const ids=photoClubIds(parseClubMediaScope(scope.data));
          if(!ids.length){if(alive)setTours([]);return;}
          const result=await observeTrackerContextRead(supabase.from('tournaments').select('id,name,status,club_id').in('club_id',ids).order('created_at',{ascending:false}).abortSignal(abort.signal));
          const rows:unknown=result.data;
          if(result.error||!Array.isArray(rows)||rows.some(row=>!row||typeof row.id!=='string'||typeof row.name!=='string'||typeof row.status!=='string'||!ids.includes(row.club_id)))throw new Error('gallery_scope_unverified');
          if(alive)setTours(rows as TourRow[]);
        }catch{if(alive){setTourError(true);setTours([]);}}
        return;
      }
      // SETOF uuid can come back as bare strings or {<rpc_name>: uuid} rows — normalize both.
      const extractIds = (rows: unknown, key: string): string[] =>
        ((rows ?? []) as unknown[])
          .map((r) => (typeof r === "string" ? r : (r as Record<string, string>)[key] ?? null))
          .filter((v): v is string => typeof v === "string");
      // floor_club_ids may not be applied live yet (its migration is owner-gated). Use
      // allSettled + per-result error checks so a missing/erroring floor RPC degrades to []
      // WITHOUT taking media down with it — and a rejected promise can't crash the effect.
      const idsFrom = (res: PromiseSettledResult<any>, key: string): string[] =>
        res.status === "fulfilled" && !res.value?.error ? extractIds(res.value?.data, key) : [];
      const [mediaRes, floorRes] = await Promise.allSettled([
        supabase.rpc("media_club_ids" as any, { _user_id: userId } as any),
        supabase.rpc("floor_club_ids" as any, { _user_id: userId } as any),
      ]);
      const clubIds = Array.from(new Set([
        ...idsFrom(mediaRes, "media_club_ids"),
        ...idsFrom(floorRes, "floor_club_ids"),
      ]));
      if (!clubIds.length) { if (alive) setTours([]); return; }
      const { data } = await supabase
        .from("tournaments")
        .select("id, name, status, club_id")
        .in("club_id", clubIds)
        .order("created_at", { ascending: false });
      if (alive) setTours((data ?? []) as TourRow[]);
    })();
    return () => { alive = false; abort.abort(); };
  }, [userId,tourRetry]);

  const loadPhotos = useCallback(async (id: string) => {
    if (!id || currentTour.current !== id) return;
    photoRequest.current.controller?.abort();
    const controller = new AbortController(), generation = ++photoRequest.current.generation;
    photoRequest.current.controller = controller;
    const isCurrent = () => !controller.signal.aborted && currentTour.current === id && photoRequest.current.generation === generation;
    setPhotoRead({ tourId: id, rows: [], loading: true, error: false });
    try {
      const { data, error } = await observeTrackerContextRead(supabase
        .from("tournament_photos" as any)
        .select("id, tournament_id, photo_url, storage_path, created_at")
        .eq("tournament_id", id)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
        .abortSignal(controller.signal));
      if (!isCurrent()) return;
      // This source-only relation is absent from generated Database types. Validate its wire DTO.
      const rows: unknown = data;
      if (error || !Array.isArray(rows) || !rows.every(isPhotoRow) || rows.some(row => row.tournament_id !== id)) throw new Error('photo_read_unverified');
      setPhotoRead({ tourId: id, rows, loading: false, error: false });
    } catch {
      if (isCurrent()) setPhotoRead({ tourId: id, rows: [], loading: false, error: true });
    } finally {
      controller.abort();
      if (photoRequest.current.controller === controller) photoRequest.current.controller = undefined;
    }
  }, []);

  useEffect(() => {
    const request = photoRequest.current;
    if (tourId) void loadPhotos(tourId);
    return () => { ++request.generation; request.controller?.abort(); };
  }, [tourId, loadPhotos]);

  const uploadFiles = async (files: FileList) => {
    if (!tourId || loadingPhotos || photoError || mutation.current || pending) return;
    const selectedTour=tourId;
    const isCurrent=()=>mounted.current&&currentTour.current===selectedTour;
    const list = Array.from(files);
    if (photos.length + list.length > MAX_PER_TOUR) {
      toast.error(`Tối đa ${MAX_PER_TOUR} ảnh mỗi giải`);
      return;
    }
    mutation.current=true;setBusy(true);
    let ok = 0;
    for (const raw of list) {
      if(!isCurrent())break;
      if (!raw.type.startsWith("image/")) { toast.error(`${raw.name}: phải là ảnh`); continue; }
      if (raw.size > MAX_BYTES) { toast.error(`${raw.name}: tối đa 10MB`); continue; }
      try {
        const file = await compressImage(raw, { maxEdge: 1920, quality: 0.82 });
        if(!isCurrent())break;
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
        const path = `${selectedTour}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage.from("tournament-photos").upload(path, file, { contentType: file.type, cacheControl: "3600" });
        if(!isCurrent())break;
        if (upErr) { toast.error(upErr.message); continue; }
        if(isClubMediaPublicationEnabled()){
          const intent={id:crypto.randomUUID(),tour:selectedTour,path};
          try{await publishGallery(intent);if(isCurrent())ok+=1;}
          catch{if(isCurrent()){setPending(intent);toast.error(t('clubMedia.photoUnknown'));}break;}
          continue;
        }
        const { data: pub } = supabase.storage.from("tournament-photos").getPublicUrl(path);
        const { error: insErr } = await supabase.from("tournament_photos" as any).insert({
          tournament_id: selectedTour, photo_url: pub.publicUrl, storage_path: path, uploaded_by: userId,
        } as any);
        if (insErr) { toast.error(insErr.message); await supabase.storage.from("tournament-photos").remove([path]); continue; }
        ok += 1;
      } catch (e) {
        if(isCurrent())toast.error(e instanceof Error ? e.message : "Lỗi tải ảnh");
      }
    }
    mutation.current=false;
    if(isCurrent()){setBusy(false);if (ok) { toast.success(`Đã tải ${ok} ảnh`); void loadPhotos(selectedTour); }}
  };

  const removePhoto = async (p: PhotoRow) => {
    if (mutation.current||p.id===pending?.id||p.storage_path===pending?.path||p.tournament_id!==tourId||!confirm("Xoá ảnh này?")) return;
    const selectedTour=tourId,isCurrent=()=>mounted.current&&currentTour.current===selectedTour;
    mutation.current=true;setBusy(true);
    try{
      if(isClubMediaPublicationEnabled()){
        const {data,error}=await waitForPublicationReceipt(supabase.rpc('remove_club_gallery_photo_v1' as never,{p_tournament_id:selectedTour,p_photo_id:p.id,p_storage_path:p.storage_path} as never).abortSignal(mutationAbort.current.signal));
        const receipt=data as unknown as Record<string,unknown>|null;
        if(error||!receipt||receipt.id!==p.id||receipt.tournament_id!==selectedTour||receipt.storage_path!==p.storage_path||receipt.removed!==true)throw new Error(t('clubMedia.removeUnknown'));
      }else{
        const {data,error}=await supabase.from('tournament_photos' as never).delete().eq('id',p.id).eq('tournament_id',selectedTour).select('id');
        if(error||!Array.isArray(data)||data.length!==1)throw new Error(t('clubMedia.removeUnknown'));
      }
      if(!isCurrent())return;
      const removed=p.storage_path?await supabase.storage.from('tournament-photos').remove([p.storage_path]):{error:null,data:[]};
      if(isCurrent()){if(removed.error||!p.storage_path||!verifiedStorageRemoval(removed.data,p.storage_path))toast.error(t('clubMedia.fileCleanupPending'));else toast.success(t('clubMedia.photoRemoved'));void loadPhotos(selectedTour);}
    }catch(error){if(isCurrent())toast.error(error instanceof Error?error.message:t('clubMedia.removeUnknown'));}
    finally{mutation.current=false;if(isCurrent())setBusy(false);}
  };

  const statusLabel = (s: string) => ({ upcoming: "Sắp diễn ra", registering: "Đang ĐK", active: "Đang chạy", live: "Trực tiếp", break: "Nghỉ", final_table: "Bàn chung kết", completed: "Đã xong" } as Record<string, string>)[s] ?? s;
  const tourName = useMemo(() => tours?.find((t) => t.id === tourId)?.name ?? "", [tours, tourId]);

  if(tourError)return <Card role="alert" className="p-4 space-y-2"><p>{t('clubMedia.scopeReadError')}</p><Button variant="outline" onClick={()=>setTourRetry(x=>x+1)}>{t('clubMedia.readRetry')}</Button></Card>;
  if (tours === null) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>;

  if (tours.length === 0) {
    return (
      <Card className="p-6 text-center text-sm text-muted-foreground">
        Bạn chưa được gán CLB nào — hãy nhờ quản trị viên gán quyền media hoặc floor theo CLB để tải ảnh giải.
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <ImageIcon className="h-5 w-5 text-primary" />
        <h2 className="font-display text-lg font-bold">Ảnh giải đấu</h2>
      </div>

      <Select value={tourId} onValueChange={setTourId}>
        <SelectTrigger aria-label={t('clubMedia.chooseTournament')} disabled={busy} className="w-full sm:w-[340px]"><SelectValue placeholder="Chọn giải đấu để tải ảnh..." /></SelectTrigger>
        <SelectContent>
          {tours.map((t) => (
            <SelectItem key={t.id} value={t.id}>
              <span className="flex items-center gap-2"><span>{t.name}</span><span className="text-[10px] uppercase text-muted-foreground">{statusLabel(t.status)}</span></span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {tourId && (
        <Card className="space-y-3 p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold">{tourName} · {loadingPhotos || photoError ? "Chưa xác minh số ảnh" : `${photos.length}/${MAX_PER_TOUR} ảnh`}</div>
            <label>
              <input type="file" aria-label={t('clubMedia.uploadPhoto')} accept="image/jpeg,image/png,image/webp" multiple className="sr-only peer" disabled={busy || Boolean(pending) || loadingPhotos || photoError}
                onChange={(e) => { if (e.target.files?.length) uploadFiles(e.target.files); e.currentTarget.value = ""; }} />
              <span className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary hover:bg-primary/20 peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-disabled:opacity-50">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} {t('clubMedia.uploadPhoto')}
              </span>
            </label>
          </div>

          {pending?.tour===tourId && <div role="alert" className="space-y-2 text-sm"><p>{t('clubMedia.photoUnknown')}</p><Button disabled={busy} variant="outline" onClick={async()=>{if(mutation.current)return;mutation.current=true;setBusy(true);try{await publishGallery(pending);if(mounted.current&&currentTour.current===pending.tour){setPending(null);void loadPhotos(pending.tour);}}catch{if(mounted.current)toast.error(t('clubMedia.photoUnknown'));}finally{mutation.current=false;if(mounted.current)setBusy(false);}}}>{t('clubMedia.retry')}</Button></div>}
          {photoError ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>Chưa xác minh được ảnh của giải này. Hãy thử lại trước khi thao tác.</p>
              <Button variant="outline" onClick={() => { void loadPhotos(tourId); }}>Thử lại</Button>
            </div>
          ) : loadingPhotos ? (
            <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-primary" /></div>
          ) : photos.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border py-10 text-center text-xs text-muted-foreground">Chưa có ảnh — tải ảnh lên để hiển thị cho người xem.</div>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
              {photos.map((p) => (
                <div key={p.id} className="group relative overflow-hidden rounded-lg border border-border bg-muted/30">
                  <img src={p.storage_path&&p.photo_url.startsWith('/storage/v1/object/public/tournament-photos/')?supabase.storage.from('tournament-photos').getPublicUrl(p.storage_path).data.publicUrl:p.photo_url} alt="" loading="lazy" className="h-28 w-full object-cover" />
                  <Button size="sm" variant="ghost" disabled={busy||p.id===pending?.id||p.storage_path===pending?.path} aria-label={t('clubMedia.removePhoto')} onClick={() => removePhoto(p)}
                    className="absolute right-1 top-1 h-11 w-11 bg-black/55 p-0 text-destructive opacity-100 transition sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
