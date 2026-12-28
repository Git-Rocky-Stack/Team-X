import { useState } from 'react';

import { Downloads } from './downloads.js';
import { RepoDetail } from './repo-detail.js';

import { Glass, Plate, SubviewState, ViewHeader } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { useHfSearch } from '@/hooks/use-local-gguf.js';
import { errorMessage } from '@/lib/errors.js';

const MAX_TAGS = 3;

export function DiscoverPanel() {
  const [draft, setDraft] = useState('');
  const [query, setQuery] = useState('');
  const [openRepoId, setOpenRepoId] = useState<string | null>(null);
  const results = useHfSearch(query, {});

  function resultList() {
    if (query === '') return null;
    if (results.isFetching) return <SubviewState state="loading" title="Searching the Hub" />;
    if (results.isError) {
      return (
        <SubviewState
          state="error"
          title="The search failed"
          description={errorMessage(results.error)}
          action={
            <Button variant="outline" size="xs" onClick={() => void results.refetch()}>
              Retry
            </Button>
          }
        />
      );
    }
    if (!results.data || results.data.length === 0) {
      return (
        <SubviewState
          state="empty"
          title="No results"
          description={`Nothing on the Hub with GGUF files matches "${query}".`}
        />
      );
    }
    return (
      <Glass className="divide-y divide-hairline">
        {results.data.map((repo) => (
          <button
            key={repo.repoId}
            type="button"
            className="display-row"
            onClick={() => setOpenRepoId(repo.repoId)}
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate text-body-sm">{repo.repoId}</span>
              {repo.description ? (
                <span className="line-clamp-2 text-caption text-muted-foreground">
                  {repo.description}
                </span>
              ) : null}
              {repo.tags.length > 0 ? (
                <span className="block truncate text-caption text-muted-foreground">
                  {repo.tags.slice(0, MAX_TAGS).join(', ')}
                </span>
              ) : null}
            </span>
            <span className="w-40 shrink-0 text-right text-caption tabular-nums">
              <span className="block">{repo.downloads.toLocaleString()} downloads</span>
              <span className="block text-muted-foreground">
                {repo.likes.toLocaleString()} likes
              </span>
            </span>
          </button>
        ))}
      </Glass>
    );
  }

  return (
    <div className="rack" data-models-panel="discover">
      <ViewHeader
        title="Hugging Face models"
        description="Find GGUF models on the Hub and download them to this computer."
      />

      <Plate bodyClassName="flex flex-col gap-3">
        <form
          className="space-y-1"
          onSubmit={(event) => {
            event.preventDefault();
            setQuery(draft.trim());
            setOpenRepoId(null);
          }}
        >
          <Label htmlFor="hf-search">Search repositories</Label>
          <div className="flex items-center gap-2">
            <Input
              id="hf-search"
              value={draft}
              autoComplete="off"
              placeholder="qwen3, llama, phi"
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button type="submit" disabled={draft.trim() === ''}>
              Search
            </Button>
          </div>
        </form>
        {resultList()}
      </Plate>

      <Downloads />

      <RepoDetail repoId={openRepoId} onClose={() => setOpenRepoId(null)} />
    </div>
  );
}
