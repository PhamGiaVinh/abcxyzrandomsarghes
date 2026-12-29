import { act, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ClubMediaFeed } from './ClubMediaFeed';

const read = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: (_: string, args: { p_club_id: string }) => ({
    abortSignal: (signal: AbortSignal) => read(args.p_club_id, signal),
  }) },
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const x = '59cf0000-0000-4000-8000-000000000011';
const y = '59cf0000-0000-4000-8000-000000000012';
function reply(club_id: string, title: string) {
  return { data: { version: 1, club_id, posts: [{
    id: '59cf0000-0000-4000-8000-000000000031', club_id, title, body: 'Body',
    media_paths: [], published_at: '2026-11-30T00:00:00Z',
  }] } };
}
afterEach(() => { read.mockReset(); vi.restoreAllMocks(); });

it('reads a newly published post on return and reconnect, ignoring events while hidden', async () => {
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  read.mockResolvedValueOnce(reply(x, 'First')).mockResolvedValueOnce(reply(x, 'Second')).mockResolvedValueOnce(reply(x, 'Third'));
  const view = render(<ClubMediaFeed clubId={x} />);
  await screen.findByText('First');
  visibility.mockReturnValue('hidden');
  window.dispatchEvent(new Event('online'));
  document.dispatchEvent(new Event('visibilitychange'));
  expect(read).toHaveBeenCalledTimes(1);
  visibility.mockReturnValue('visible');
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
  await screen.findByText('Second');
  window.dispatchEvent(new Event('online'));
  await screen.findByText('Third');
  view.unmount();
  window.dispatchEvent(new Event('focus'));
  expect(read).toHaveBeenCalledTimes(3);
});

it('aborts the focus read for X and ignores its late response after switching to Y', async () => {
  let finish!: (v: ReturnType<typeof reply>) => void;
  read.mockResolvedValueOnce(reply(x, 'First')).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(reply(y, 'Other'));
  const view = render(<ClubMediaFeed clubId={x} />);
  await screen.findByText('First');
  window.dispatchEvent(new Event('focus'));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  view.rerender(<ClubMediaFeed clubId={y} />);
  await screen.findByText('Other');
  expect(read.mock.calls[1][1].aborted).toBe(true);
  await act(async () => finish(reply(x, 'Late')));
  expect(screen.queryByText('Late')).toBeNull();
  expect(screen.getByText('Other')).toBeVisible();
});
