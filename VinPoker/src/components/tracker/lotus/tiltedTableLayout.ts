export type Point = {
    x: number;
    y: number;
};
// Between the plates and the board on a narrow panel, allow one labelled wager per seat.
const compactLotusBets: Record<number, Point> = {
    1: { x: 38, y: 77 }, 2: { x: 27.5, y: 65 }, 3: { x: 24.5, y: 53.5 },
    4: { x: 30, y: 36.3 }, 5: { x: 50, y: 36.3 }, 6: { x: 70, y: 36.3 },
    7: { x: 75.5, y: 53.5 }, 8: { x: 72.5, y: 65 }, 9: { x: 62, y: 77 },
};
const compactDealerPoints: Record<number, Point> = {1:{x:47,y:76},2:{x:39,y:40},3:{x:39,y:40},4:{x:39,y:36},5:{x:59,y:36},6:{x:66,y:36},7:{x:76,y:36},8:{x:80,y:61},9:{x:66,y:78}};
const wideDealerPoints: Record<number, Point> = {1:{x:39,y:78},2:{x:22,y:56},3:{x:19,y:40},4:{x:39,y:30},5:{x:54,y:31},6:{x:63,y:28},7:{x:80,y:36},8:{x:80,y:63},9:{x:68,y:78}};
export function tiltedTableLayout(w: number, mini = false, skin: 'tilted' | 'lotus' = 'tilted') {
    const narrow = w < 640;
    const compactLotus = skin === 'lotus' && narrow;
    const h = compactLotus ? Math.max(mini ? 142 : 185, w * .62 + 6)
        : mini ? Math.max(230, w * .62) : narrow ? Math.max(302, w * .73) : w / 1.9 + 40;
    const sw = w * .96, sh = sw * 650 / 1200;
    const seats: Record<number, Point> = narrow ? { 1: { x: 30, y: 85 }, 2: { x: 14, y: 65 }, 3: { x: 14, y: 37 }, 4: { x: 24, y: 15 }, 5: { x: 50, y: 15 }, 6: { x: 76, y: 15 }, 7: { x: 86, y: 37 }, 8: { x: 86, y: 65 }, 9: { x: 70, y: 85 } } : { 1: { x: 31, y: 85 }, 2: { x: 9, y: 69 }, 3: { x: 9, y: 32 }, 4: { x: 28, y: 15 }, 5: { x: 50, y: 15 }, 6: { x: 72, y: 15 }, 7: { x: 91, y: 32 }, 8: { x: 91, y: 69 }, 9: { x: 69, y: 85 } };
    if (compactLotus) {
        seats[2].x = seats[3].x = 11;
        seats[7].x = seats[8].x = 89;
        seats[4].x = 28.5;
        seats[6].x = 71.5;
        seats[4].y = seats[5].y = seats[6].y = 18.5;
        seats[3].y = seats[7].y = 35;
        seats[2].y = seats[8].y = 68;
    }
    if (skin === 'lotus' && !narrow) seats[4].y = seats[5].y = seats[6].y = 19;
    const bets = compactLotus ? compactLotusBets : Object.fromEntries(Object.entries(seats).map(([id, p]) =>
        [id, { x: 50 + (p.x - 50) * .66, y: 50 + (p.y - 50) * .64 }])) as Record<number, Point>;
    return { h, narrow, seats, bets, dealer: compactLotus ? compactDealerPoints : wideDealerPoints, surface: { left: 2, top: (h - sh) / 2 / h * 100, width: 96, height: sh / h * 100 }, board: { x: 50, y: compactLotus ? 52 : 48 }, pot: { x: 50, y: compactLotus ? 64 : 59 }, logo: { x: 50, y: 39 }, pod: compactLotus ? Math.min(80, w * .207) : narrow ? Math.min(76, w * .24) : Math.min(154, w * .138) };
}
export const at = (p: Point) => ({ left: p.x + '%', top: p.y + '%', transform: 'translate(-50%,-50%)' });

export const lotusIdentity = {
    wordmark: { x: 50, y: 35 },
    seal: { x: 50, y: 69 },
    narrowSeal: { x: 50, y: 80 },
};
