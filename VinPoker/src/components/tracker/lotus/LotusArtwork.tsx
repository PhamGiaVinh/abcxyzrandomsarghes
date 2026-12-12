import table from './lotus/table.webp';
import seal from './lotus/seal.webp';
import chip100 from './lotus/chip-100.webp';
import chip500 from './lotus/chip-500.webp';
import chip1k from './lotus/chip-1k.webp';
import chip5k from './lotus/chip-5k.webp';
import chip25k from './lotus/chip-25k.webp';

export function LotusSurface() {
  return <img className="lotus-surface" src={table} alt="" draggable={false} />;
}

export function LotusSeal() {
  return <span className="lotus-seal"><img src={seal} alt="" /></span>;
}

export function LotusChips({ side }: { side: 'left' | 'right' }) {
  const pair = side === 'left' ? [chip25k, chip5k] : [chip500, chip1k];
  return <span className="lotus-chips" aria-hidden="true">
    {pair.map(src => <img key={src} src={src} alt="" />)}
  </span>;
}

export function LotusBetChip() {
  return <img src={chip100} className="lotus-bet-chip" alt="" />;
}
