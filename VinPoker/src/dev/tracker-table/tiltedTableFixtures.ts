export const appearanceCases = ['default', 'stored', 'stored-old', 'loading-known', 'loading', 'error-known', 'error', 'unknown', 'logo-error', 'logo-only', 'partial'];
export function previewAppearance(name = 'default') {
    const d = { felt: '#11161a', rail: '#29824a', label: 'Default confirmed', logo: null as string | null };
    if (name === 'stored-old')
        return { ...d, felt: '#143d32', rail: '#a68b4c', label: 'Stored legacy colors' };
    if (['stored', 'loading-known', 'error-known'].includes(name))
        return { ...d, felt: '#15384c', rail: '#a68b4c', label: name };
    if (['loading', 'error', 'unknown'].includes(name))
        return { ...d, felt: '#202327', rail: '#565d61', label: name + ' / source unconfirmed' };
    if (name === 'partial')
        return { ...d, rail: '#a68b4c', label: 'Missing felt / field fallback' };
    if (name === 'logo-error')
        return { ...d, felt: '#15384c', logo: '/__dev/missing-logo.svg', label: 'Logo error / colors retained' };
    if (name === 'logo-only')
        return { ...d, label: 'Logo only / field fallback', logo: 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="140" height="30"><text x="5" y="24" fill="white" font-size="24">CLUB TEST</text></svg>') };
    return d;
}
