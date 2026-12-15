import { useId } from 'react';
import materialWeights from './table-material.png';
import studioReflection from './table-light.png';

interface SurfaceProps {
  felt?: string;
  rail?: string;
  mini?: boolean;
}

function channels(hex: string) {
  return [1, 3, 5].map(offset => parseInt(hex.slice(offset, offset + 2), 16) / 255);
}

/** The same photographed-style lighting is reused for every tournament dye. */
export function TiltedTableSurface({ felt = '#11161a', rail = '#29824a', mini = false }: SurfaceProps) {
  const id = 'tilted' + useId().replace(/:/g, '');
  const cloth = channels(felt);
  const cushion = channels(rail);
  const dyeMatrix = cloth.map((value, i) =>
    [value, cushion[i], 0, 0, 0].join(' ')
  ).concat('0 0 0 1 0').join(' ');

  return (
    <svg data-tilted-surface aria-hidden="true" focusable="false" viewBox="0 0 1200 650"
      width="100%" height="100%" style={{ overflow: 'visible', pointerEvents: 'none' }}>
      <defs>
        <filter id={id + '-dye'} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feColorMatrix type="matrix" values={dyeMatrix} />
        </filter>
        <radialGradient id={id + '-floor'}>
          <stop offset=".7" stopColor="#010304" stopOpacity=".92" />
          <stop offset=".91" stopColor="#010304" stopOpacity=".68" />
          <stop offset="1" stopColor="#010304" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="612" cy="385" rx="608" ry="250" fill={'url(#' + id + '-floor)'} />
      <g style={{ isolation: 'isolate' }}>
        <image href={materialWeights} width="1200" height="650" filter={'url(#' + id + '-dye)'} />
        <image href={studioReflection} width="1200" height="650"
          opacity={mini ? .94 : 1} style={{ mixBlendMode: 'screen' }} />
      </g>
    </svg>
  );
}
