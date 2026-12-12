import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { formatStack, type LiveFeltProps } from '@/components/cashier/tournament-live/LiveFelt';
import { PlayerSeatPortrait, PlayerSeatPlate } from '@/components/tracker/PlayerSeat';
import { PokerCard, CardBack } from '@/components/cashier/tournament-live/PokerVisuals';
import { ChipStack } from '@/components/cashier/tournament-live/ChipStack';
import { TablePot } from '@/components/tracker/TablePot';
import { TableLogo } from '@/components/tracker/TableIdentity';
import { TiltedTableSurface } from './TiltedTableSurface';
import { tiltedTableLayout, at, lotusIdentity } from './tiltedTableLayout';
import { previewAppearance } from './tiltedTableFixtures';
import './tiltedTablePreview.css';
import { LotusSurface, LotusSeal, LotusChips, LotusBetChip } from './LotusArtwork';
import { LotusPlayerSeat } from './LotusPlayerSeat';
import './lotusPreview.css';
export function TiltedTableScene({ data, detail = 'full', appearanceCase = 'default', guides = false, empty = false, skin = 'tilted' }: {
    data: LiveFeltProps;
    skin?: 'tilted' | 'lotus';
    detail?: 'full' | 'thumbnail';
    appearanceCase?: string;
    guides?: boolean;
    empty?: boolean;
}) {
    const root = useRef<HTMLDivElement>(null), [w, setW] = useState(300), [motion, setMotion] = useState(false);
    useEffect(() => { const el = root.current!; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect(); }, []);
    const lotus = skin === 'lotus';
    const mini = detail === 'thumbnail', g = tiltedTableLayout(w, mini, skin), a = previewAppearance(appearanceCase);
    const cw = mini ? (lotus ? 15 : 18) : lotus && g.narrow ? Math.min(32, w * .059) : g.narrow ? 25 : Math.min(60, w * .052);
    const hw = mini ? 14 : g.narrow ? 20 : cw * .8;
    return <><div ref={root} data-tilted-scene data-skin={skin} data-detail={detail} className="tilted-scene" style={{ height: g.h, '--pod-width': g.pod + 'px' } as CSSProperties}>
    {lotus ? <LotusSurface /> : <div className="tilted-art" style={{ left: g.surface.left + '%', top: g.surface.top + '%', width: g.surface.width + '%', height: g.surface.height + '%' }}><TiltedTableSurface felt={a.felt} rail={a.rail} mini={mini}/></div>}
        {!empty && <><div className="tilted-logo" style={at(lotus ? lotusIdentity.wordmark : g.logo)}>{lotus ? 'VBacker' : <TableLogo url={a.logo}/>}</div>
        {lotus && <div className="lotus-mark" style={at(g.narrow ? lotusIdentity.narrowSeal : lotusIdentity.seal)}><LotusSeal/></div>}
        <div data-read-zone="board" className="tilted-board" style={at(g.board)}>{data.displayCards.filter(Boolean).map((c, i) => <PokerCard key={i} card={c} style={{ width: cw, height: cw * 1.4 }}/>)}</div>
        <div data-read-zone="pot" className="tilted-pot" style={at(g.pot)}>{lotus && !mini && <LotusChips side="left"/>}<TablePot compactTotal={lotus} total={formatStack(data.potSize)} layers={mini ? undefined : data.potBreakdown?.pots} formatAmount={formatStack}/>{lotus && !mini && <LotusChips side="right"/>}</div>
            {data.seats.map(s => {
                const point = g.seats[s.seat_number];
                if (!point)
                    return null;
                if (lotus) return <LotusPlayerSeat key={s.seat_number} seat={s} style={at(point)} thumbnail={mini}
                    hideCards={data.hideHoleCards} hideUnrecorded={data.hideUnrecordedHoleCards}/>;
                return <div key={s.seat_number} data-physical-seat={s.seat_number} className="tilted-seat" style={at(point)}><PlayerSeatPortrait name={s.display_name} photo={s.avatar_url} seat={s.seat_number} style={{ width: mini ? 23 : g.narrow ? 30 : Math.min(79, w * .068), height: mini ? 23 : g.narrow ? 30 : Math.min(79, w * .068) }}/>
                {!mini && <div className="tilted-holes">{[0, 1].map(i => {
                    const style = { width: hw, height: hw * 1.4 };
                    const card = s.hole_cards?.[i];
                    if (card) return <PokerCard key={i} card={card} style={style}/>;
                    return <CardBack key={i} style={style}/>;
                })}</div>}
                <div data-read-zone="seat"><PlayerSeatPlate seat={s.seat_number} name={s.display_name} title={s.display_name + ' / ' + s.chip_count}><strong className="tracker-seat-stack">{formatStack(s.chip_count)}</strong></PlayerSeatPlate></div>
                {!mini && (s.is_folded || s.is_all_in) && <span className="tilted-state">{s.is_all_in ? 'ALL IN' : 'FOLD'}</span>}</div>;
            })}
        {!mini && data.seats.filter(s => (s.display_committed_bet ?? s.current_bet ?? 0) > 0).map(s => <div key={s.seat_number} data-read-zone="bet" className="tilted-bet" style={at(g.bets[s.seat_number])}>{lotus ? <><LotusBetChip/><span>{formatStack(s.display_committed_bet ?? s.current_bet ?? 0)}</span></> : <ChipStack label={formatStack(s.display_committed_bet ?? s.current_bet ?? 0)} sizeStyle={{ width: '9px', fontSize: '10px' }}/>}</div>)}
        {motion && <span className="tilted-motion" onAnimationEnd={() => setMotion(false)} style={{ left: g.bets[2].x + '%', top: g.bets[2].y + '%', '--dx': (g.pot.x - g.bets[2].x) * w / 100 + 'px', '--dy': (g.pot.y - g.bets[2].y) * g.h / 100 + 'px' } as CSSProperties}>●</span>}</>}
    {guides && <><div className="tilted-guide" style={{ left: g.surface.left + '%', top: g.surface.top + '%', width: g.surface.width + '%', height: g.surface.height + '%' }}/>{Object.entries(g.seats).map(([id, p]) => <i key={id} className="tilted-guide-dot" style={at(p)}>{id}</i>)}</>}
    </div>{!lotus && <div className="tilted-caption">{a.label}{!mini && <button onClick={() => setMotion(true)}>Thử đường chip</button>}</div>}</>;
}
