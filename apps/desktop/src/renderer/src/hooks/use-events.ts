import {
  type InfiniteData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { ListEventsResponse } from '@team-x/shared-types';
import { useMemo } from 'react';

import { ipc } from '@/lib/ipc.js';

const PAGE_SIZE = 50;
const POLL_MS = 5_000;

type Cursor = number | undefined;
type Loaded = InfiniteData<ListEventsResponse, Cursor>;

/**
 * The loaded pages with the newest page added on top. When the two do not
 * touch, too much has happened to know what lies between them, so only the
 * newest page stays.
 */
function withNewest(loaded: Loaded | undefined, newest: ListEventsResponse): Loaded | undefined {
  const [first, ...older] = loaded?.pages ?? [];
  if (!loaded || !first) return loaded;
  const known = new Set(first.events.map(({ id }) => id));
  const added = newest.events.filter(({ id }) => !known.has(id));
  if (added.length === 0) return loaded;
  if (added.length === newest.events.length && known.size > 0) {
    return { pages: [newest], pageParams: [undefined] };
  }
  return { ...loaded, pages: [{ ...first, events: [...added, ...first.events] }, ...older] };
}

/**
 * The workspace's events, newest first. Older pages load on request and are
 * read once, because an event never changes. Only the newest page is polled.
 */
export function useTimelineEvents(companyId: string | null) {
  const client = useQueryClient();
  const queryKey = ['events', 'timeline', companyId];
  const read = (cursor?: number) =>
    ipc.events.list({ companyId: companyId ?? '', limit: PAGE_SIZE, ...(cursor && { cursor }) });

  const timeline = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => read(pageParam),
    initialPageParam: undefined as Cursor,
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    enabled: companyId !== null,
    staleTime: Number.POSITIVE_INFINITY,
  });

  useQuery({
    queryKey: ['events', 'newest', companyId],
    queryFn: async () => {
      const newest = await read();
      client.setQueryData<Loaded>(queryKey, (loaded) => withNewest(loaded, newest));
      return newest.events[0]?.id ?? null;
    },
    enabled: timeline.isSuccess,
    refetchInterval: POLL_MS,
  });

  const pages = timeline.data?.pages;
  const events = useMemo(() => pages?.flatMap((page) => page.events) ?? [], [pages]);
  return { ...timeline, events };
}
