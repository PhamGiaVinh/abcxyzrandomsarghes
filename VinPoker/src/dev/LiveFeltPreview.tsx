// DEV-ONLY visual harness for the tracker LiveFelt. Gated to import.meta.env.DEV in
// App.tsx (route + lazy chunk tree-shaken from production). Reached only at
// /__dev/livefelt; not linked anywhere. Renders the REAL <LiveFelt> (and, in play
// mode, the REAL <ReplayScrubber>) from deterministic fixtures — no Supabase, no
// auth, no real tournament/player data.
//
// URL params:
//   fixture      = fold-walk | showdown | allin-sidepots | best-five-quads |
//                  board-plays | chop                       (default allin-sidepots)
//   seats        = 3 | 6 | 9                               (default 9)
//   step         = <frame index>                           (default: final frame)
//   play         = 0 | 1  (mount ReplayScrubber, auto-play) (default 0)
//   speed        = playback speed multiplier for play mode  (default 1)
//   orientation  = landscape | portrait                     (default landscape)
//   viewerLayout = 0 | 1                                    (default 1)
//   compact      = 0 | 1                                    (default 1)
//   tableFx      = 0 | 1                                    (default 1)
//   wrap         = plain | console | hub  (consumer sims)   (default plain)
//   width        = <px> fixed test-bed width                (default: viewport)
//
// The default param set (viewerLayout=1 compact=1 tableFx=1, landscape, 9 seats,
// allin-sidepots) reproduces the owner's problem configuration.

import { cloneElement, useEffect, useMemo, useRef, useState } from "react";
import { TrackerViewerCardProvider, TrackerCardStyleToggle } from '@/components/tracker/TrackerCardStyle';
import { useSearchParams } from "react-router-dom";
import { LiveFelt } from "@/components/cashier/tournament-live/LiveFelt";
import { TrackerVisualStyles } from "@/components/cashier/tournament-live/PokerVisuals";
import { ReplayScrubber } from "@/components/cashier/tournament-live/ReplayScrubber";
import { buildReplayFrames, detectBigBlind, type ReplayFrame } from "@/lib/tracker-poker/replayEngine";
import { formatViewerBB } from "@/lib/tracker-poker/viewerAmounts";
import {
  resolveVerifiedPayoutPresentation,
  selectVerifiedPotLayerPresentation,
} from "@/lib/tracker-poker/replayBestFiveFocus";
import { createReplayRunoutPresentation, orderedShowdownPlayers, replayRunoutFocusPhase, type ReplayRunoutPresentation } from "@/lib/tracker-poker/replayRunoutTimeline";
import { useTrackerRunoutSounds } from "@/lib/tracker-poker/useTrackerRunoutSounds";
import { markPokerSoundGesture, playPokerLiveSound } from "@/lib/pokerLiveSound";
import { deriveReplayTableMotionEvents, type TableMotionEvent } from "@/lib/tracker-poker/tableMotion";
import { deriveReplayPlaybackFx } from "@/lib/tracker-poker/replayFx";
import { buildFixtureHand, type LiveFeltFixtureName } from "./livefeltFixtures";

import { TiltedTableScene } from './tracker-table/TiltedTableScene';
import { appearanceCases } from './tracker-table/tiltedTableFixtures';
const FIXTURES: LiveFeltFixtureName[] = [
  "verified-sidepots", "verified-fold", "verified-bba-jj",
  "fold-walk",
  "showdown",
  "allin-sidepots",
  "best-five-quads",
  "board-plays",
  "chop",
];

export default function LiveFeltPreview() {
  const [params] = useSearchParams();
  return <TrackerViewerCardProvider>{params.get("design") !== "lotus" && <TrackerCardStyleToggle />}<LiveFeltPreviewContent /></TrackerViewerCardProvider>;
}

function LiveFeltPreviewContent() {
  const [params,setParams] = useSearchParams();
  const fixtureParam = params.get("fixture") as LiveFeltFixtureName | null;
  const lotus = params.get("design") === "lotus";
  const fixture: LiveFeltFixtureName = fixtureParam && FIXTURES.includes(fixtureParam) ? fixtureParam : lotus ? "showdown" : "allin-sidepots";
  const seats = Math.max(3, Math.min(9, Number(params.get("seats")) || 9));
  const play = params.get("play") === "1";
  const orientation = params.get("orientation");
  const viewerLayout = params.get("viewerLayout") !== "0";
  const compact = params.get("compact") !== "0";
  const tableFx = params.get("tableFx") !== "0";
  const wrap = params.get("wrap") ?? "plain";
  const widthPx = Number(params.get("width")) || 0;
  const speed = Number(params.get("speed")) || 1;

  const hand = useMemo(() => buildFixtureHand(fixture, seats), [fixture, seats]);
  // trackBets mirrors the real viewer: ReplayScrubber passes it when compact is on.
  const frames = useMemo(() => buildReplayFrames(hand, { trackBets: viewerLayout && compact }), [hand, viewerLayout, compact]);
  const stepParam = params.get("step");
  const step = stepParam == null ? frames.length - 1 : Math.max(0, Math.min(frames.length - 1, Number(stepParam) || 0));
  const requestedPotIndex = Math.max(0, Number(params.get("pot")) || 0);
  const [selectedPotIndex,setSelectedPotIndex]=useState(requestedPotIndex);
  useEffect(()=>{setSelectedPotIndex(requestedPotIndex);},[hand,requestedPotIndex]);

  const [frame, setFrame] = useState<ReplayFrame>(frames[step]);
  const [runout, setRunout] = useState<ReplayRunoutPresentation | null>(null);
  const [motionSpeed, setMotionSpeed] = useState(1);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  useEffect(() => { if (!play) setFrame(frames[step]); }, [frames, step, play]);

  // Play mode mirrors the real viewer's replay FX derivation (forward-only, single-step):
  // a chip-action frame fires one chipPush so the felt's chip-fly (and its Phase-3 queue
  // cap) can be exercised at high speed.
  const [chipPush, setChipPush] = useState<{ seatNumber: number; nonce: number; kind?: string } | null>(null);
  const prevFxRef = useRef<{ index: number | null; board: number }>({ index: null, board: 0 });
  const previousFrame = useRef<ReplayFrame | null>(null);
  const [motionEvents, setMotionEvents] = useState<TableMotionEvent[]>([]);
  const motionHandKey = hand.hand_id ?? fixture;
  const handleFrame = (f: ReplayFrame, source: string) => {
    if (f.spectatorProgress) {setFrame(f);return;}
    const boardN = f.displayCards.filter(Boolean).length;
    const fx = deriveReplayPlaybackFx({
      prevIndex: prevFxRef.current.index,
      prevBoard: prevFxRef.current.board,
      index: f.index,
      board: boardN,
      actionType: f.latestAction?.action_type ?? null,
      seatNumber: f.latestAction?.seat_number ?? 0,
    });
    prevFxRef.current = { index: f.index, board: boardN };
    if (fx.chipPush && f.latestAction) setChipPush({ seatNumber: f.latestAction.seat_number, nonce: f.index, kind: f.latestAction.action_type });
    const payoutOwnsFinalFrame = f.index === frames.length - 1 && hand.publicSettlement?.status === "verified";
    const events = source === "playback" && !payoutOwnsFinalFrame ? deriveReplayTableMotionEvents({ handId: motionHandKey, previous: previousFrame.current, current: f }) : [];
    if (!mutedRef.current) {
      if (source === "playback" && fx.action && (fx.action === "all_in" || fx.action.startsWith("post_"))) playPokerLiveSound(fx.action, { bypassStoredMute: true, profile: "tracker" });
    }
    if (events.length) setMotionEvents(events);
    previousFrame.current = f;
    setFrame(f);
  };

  const bb = detectBigBlind(hand);
  const formatBB = (n: number): string | null => formatViewerBB(n, bb);
  const blinds = bb > 0 ? { sb: hand.small_blind ?? bb / 2, bb, ante: hand.ante ?? 0 } : null;
  const verifiedPresentation = useMemo(() => resolveVerifiedPayoutPresentation({
    handId: hand.hand_id ?? `fixture-${fixture}-${hand.hand_number}`,
    frame,
    finalFrameIndex: frames.length - 1,
    settlement: hand.publicSettlement,
    locale: "vi",
  }), [fixture, frame, frames.length, hand]);
  const visiblePresentation = useMemo(
    () => selectVerifiedPotLayerPresentation(verifiedPresentation, runout?.potAwardIndex ?? selectedPotIndex),
    [selectedPotIndex, runout?.potAwardIndex, verifiedPresentation],
  );
  useTrackerRunoutSounds(runout, play, muted, Boolean(visiblePresentation.winners.some(winner => winner.bestFive.length === 5)), playing);

  const staticPayoutPresentation = play && runout ? runout : visiblePresentation.enabled
    ? createReplayRunoutPresentation(
        `${visiblePresentation.handId}:${visiblePresentation.frameIndex}:dev-fixture`,
        "static",
        selectedPotIndex,
      )
    : null;

  const equityPreview=params.get('equity')==='runner';
  const felt = (
    <LiveFelt
      skin={params.get("design") === "production-lotus" ? "lotus" : "classic"}
      hideHoleCards={play && frame.holeCardsDealt === false}
      seats={frame.seats.map((seat,i) => ({ ...seat,
        ...(equityPreview?{is_all_in:i<2,is_folded:i>=2,hole_cards:i===0?['As','Ks']:i===1?['Qd','Qh']:undefined,net_won:null,pot_winner:false}:{}),
        ...(params.get('stress') === '1' ? { display_name: `Nguyễn Hoàng Minh Anh · ${seat.seat_number}`, chip_count: 123456789012 } : {}),
        ...(params.has('allbets') ? { is_folded: false, current_bet: 1000000, display_committed_bet: 1000000 } : {}),
      }))}
      revealOrder={play && runout && runout.phase !== "static" && frame.revealHoleCards
        ? orderedShowdownPlayers(
            frame.seats.filter(seat => !seat.is_folded && seat.hole_cards?.length === 2),
            hand.actions,
            hand.button_seat,
          )
        : undefined}
      lastActorId={frame.lastActorId}
      displayCards={(equityPreview?['Qc','7s','2d','','']:frame.displayCards).map((card, index) => runout && index >= runout.visibleBoardCount ? "" : card)}
      potSize={frame.potSize}
      potBreakdown={equityPreview?null:frame.potBreakdown}
      multiTableUnresolved={false}
      handNumber={hand.hand_number}
      latestAction={frame.latestAction}
      showdownResult={frame.showdownResult}
      formatBB={formatBB}
      portrait={orientation ? orientation === "portrait" : undefined}
      buttonSeat={params.has('buttonSeat') ? Number(params.get('buttonSeat')) : hand.button_seat}
      viewerLayout={viewerLayout}
      viewerAmountsInBB={viewerLayout}
      compact={compact}
      tableFx={tableFx}
      collectCommittedChips={frame.index === frames.length - 1 && hand.actions.some((action) => action.action_type === "all_in")}
      bestFiveFocus={visiblePresentation.enabled ? visiblePresentation.focus : null}
      showdownPresentation={!equityPreview && visiblePresentation.enabled ? visiblePresentation : null}
      bestFiveFocusPhase={replayRunoutFocusPhase(staticPayoutPresentation?.phase ?? null)}
      replayRunoutPhase={staticPayoutPresentation?.phase ?? null}
      replayRunoutPresentation={staticPayoutPresentation}
      dealSound={!muted}
      spectatorProgress={frame.spectatorProgress}
      motionSpeed={motionSpeed}
      motionEnabled={play && tableFx}
      motionHandKey={motionHandKey}
      motionEvents={motionEvents}
      chipPush={chipPush}
      blinds={blinds}
    />
  );

  if (params.get("design") === "production-lotus") return <main className="lotus-preview" data-dev-livefelt-preview>
    <TrackerVisualStyles/><div className="lotus-preview__panel">{felt}</div>
    {play && <ReplayScrubber hud soundMuted={muted} hand={hand} onFrame={handleFrame} trackBets={viewerLayout && compact} onRunoutPresentation={setRunout} onPlayingChange={setPlaying}/> }
  </main>;
  if (lotus) {
    const change = (key: string, value: string) => setParams(prev => {
      const next = new URLSearchParams(prev);
      next.set(key, value);
      return next;
    });
    const compare = params.get('compare') === '1';
    const empty = params.get('empty') === '1';
    return <main className="lotus-preview" data-dev-livefelt-preview>
      <TrackerVisualStyles />
      <div className="lotus-preview__panel" style={{ width: widthPx > 0 ? widthPx : undefined, maxWidth: widthPx > 0 ? '100%' : undefined }}>
        <header className="lotus-preview__heading">
          <h1>Bàn sen</h1><span>Live Tracker · {felt.props.seats.length} người chơi mẫu</span>
        </header>
        <TiltedTableScene skin="lotus" data={felt.props} detail={params.get('detail') === 'thumbnail' ? 'thumbnail' : 'full'} empty={empty}/>
        <details className="lotus-tools">
          <summary>Công cụ xem thử</summary>
          <div className="lotus-tools__controls">
            <select aria-label="Ván mẫu" value={fixture} onChange={e => change('fixture', e.target.value)}>
              {FIXTURES.map(f => <option key={f}>{f}</option>)}
            </select>
            {[320,390,1056].map(w => <button key={w} aria-pressed={widthPx === w} onClick={() => change('width', String(w))}>{w} px</button>)}
            <button aria-pressed={widthPx === 0} onClick={() => change('width','0')}>Vừa màn hình</button>
            <button aria-pressed={empty} onClick={() => change('empty', empty ? '0' : '1')}>Khuôn trống</button>
            <button aria-pressed={compare} onClick={() => change('compare', compare ? '0' : '1')}>So với bàn hiện tại</button>
            <TrackerCardStyleToggle />
          </div>
        </details>
        {compare && <section><h2>Bàn hiện tại</h2>{felt}</section>}
        {play && <ReplayScrubber hand={hand} onFrame={handleFrame} trackBets={viewerLayout && compact}/>}
      </div>
    </main>;
  }
  if(params.get('design')==='tilted') {
 const change=(key:string,value:string)=>setParams(prev=>{const n=new URLSearchParams(prev);n.set(key,value);return n;});
 const data={...felt.props,seats:params.get('sparse')==='1'?felt.props.seats.filter(s=>[2,8].includes(s.seat_number)):felt.props.seats};
 return <div className="tilted-lab" data-dev-livefelt-preview><TrackerVisualStyles/><h1>Bản thử khuôn bàn · Chờ owner duyệt</h1><p className="text-xs text-muted-foreground">Dữ liệu mẫu · Chỉ chạy local</p>
 <div className="tilted-controls"><select aria-label="Fixture" value={fixture} onChange={e=>change('fixture',e.target.value)}>{FIXTURES.map(f=><option key={f}>{f}</option>)}</select><select aria-label="Appearance" value={params.get('appearanceCase')??'default'} onChange={e=>change('appearanceCase',e.target.value)}>{appearanceCases.map(a=><option key={a}>{a}</option>)}</select>{[320,390,1200].map(w=><button key={w} onClick={()=>change('width',String(w))}>{w}px</button>)}{['compare','guides','empty','sparse'].map(k=><button key={k} onClick={()=>change(k,params.get(k)==='1'?'0':'1')}>{k}</button>)}</div>
 <div style={{width:widthPx>0?widthPx-16:undefined,maxWidth:'100%',margin:'auto'}}>{params.get('compare')==='1'&&<section><h2>Bàn hiện tại · cùng dữ liệu</h2>{cloneElement(felt,{seats:data.seats})}</section>}<h2>Khuôn mới · SVG 2.5D</h2><TiltedTableScene data={data} detail={params.get('detail')==='thumbnail'?'thumbnail':'full'} appearanceCase={params.get('appearanceCase')??'default'} guides={params.get('guides')==='1'} empty={params.get('empty')==='1'}/></div>
 <h2>Thumbnail · các appearance độc lập</h2><div className="tilted-thumbs">{['default','stored','stored-old'].map(a=><div key={a}><TiltedTableScene data={data} detail="thumbnail" appearanceCase={a}/></div>)}</div>{play&&<ReplayScrubber hand={hand} onFrame={handleFrame} trackBets={viewerLayout&&compact}/>}</div>;
 }
  // Consumer sims: plain full-width column (spectator page), the Standalone
  // hand-input console grid, and a viewer-hub FeaturedTableCard-like padded card.
  const wrapped =
    wrap === "console" ? (
      <div className="grid gap-3 min-[1200px]:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <div>{felt}</div>
        <div className="rounded-lg border border-border/40 bg-black/20 p-3 text-xs text-muted-foreground">console panel placeholder</div>
      </div>
    ) : wrap === "hub" ? (
      <div className="rounded-xl border border-border/40 bg-card/60 p-2 sm:p-3">{felt}</div>
    ) : (
      felt
    );

  return (
    <div
      data-dev-livefelt-preview
      onPointerDown={() => markPokerSoundGesture("tracker")}
      data-viewer-shell="rpt"
      className="min-h-screen bg-background p-3"
      style={widthPx > 0 ? { width: widthPx, marginInline: "auto" } : undefined}
    >
      <TrackerVisualStyles />
      <div className="mb-2 text-[10px] text-muted-foreground">
        /__dev/livefelt · {fixture} · seats={seats} · step={play ? "play" : step}/{frames.length - 1} · {orientation} · vL={viewerLayout ? 1 : 0} compact={compact ? 1 : 0} fx={tableFx ? 1 : 0} · wrap={wrap}
      </div>
      {wrapped}
      {play && <button type="button" onClick={() => setMuted(value => !value)}>{muted ? "Unmute" : "Mute"}</button>}
      {play && (
        <div className="mt-3">
          <ReplayScrubber hand={hand} onFrame={handleFrame} hud trackBets={viewerLayout && compact}
            showdownPresentation={verifiedPresentation} onRunoutPresentation={setRunout} onSpeedChange={setMotionSpeed} onPlayingChange={setPlaying}
            selectedPotIndex={selectedPotIndex} onSelectedPotIndexChange={setSelectedPotIndex}/>
          {params.get("autoplay") !== "0" && <AutoPlay speed={speed} />}
        </div>
      )}
    </div>
  );
}

/** Play-mode helper: selects the requested speed (each speed is its own "N×" button)
 *  and presses Phát once on mount, so `play=1&speed=8` runs hands-free. */
function AutoPlay({ speed }: { speed: number }) {
  useEffect(() => {
    const root = document.querySelector("[data-dev-livefelt-preview]");
    if (!root) return;
    const buttons = [...root.querySelectorAll("button")];
    const speedBtn = buttons.find((b) => (b.textContent?.trim() ?? "") === `${speed}×`);
    speedBtn?.click();
    const playBtn = buttons.find((b) => b.getAttribute("title") === "Phát");
    playBtn?.click();
  }, [speed]);
  return null;
}
