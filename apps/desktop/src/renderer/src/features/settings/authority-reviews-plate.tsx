import type { AuthorityRequest } from '@team-x/shared-types';

import { SettingRow, SettingRows } from './setting-row.js';
import { Loaded } from './settings-plate.js';

import { Lamp, Plate, SubviewState } from '@/components/console/index.js';
import { Button } from '@/components/ui/button.js';
import { FormError } from '@/components/ui/form-error.js';
import {
  useAuthorityRequests,
  useInstalledExtensions,
  useReviewAuthorityRequest,
} from '@/hooks/use-extensions.js';

/** Extensions asking for a capability or folder they were not given. */
export function AuthorityReviewsPlate({ companyId }: { companyId: string }) {
  const requestsQuery = useAuthorityRequests(companyId, 'pending');
  const { data: extensions = [] } = useInstalledExtensions(companyId);
  const reviewRequest = useReviewAuthorityRequest(companyId);
  const waiting = requestsQuery.data?.length ?? 0;

  function review(request: AuthorityRequest, decision: 'approved' | 'denied') {
    reviewRequest.mutate({
      companyId,
      requestId: request.id,
      decision,
      reason: 'Reviewed in Settings.',
    });
  }

  return (
    <Plate
      title="Permission requests"
      action={waiting > 0 ? <Lamp label={`${waiting} waiting`} tone="hold" /> : null}
      bodyClassName="space-y-3"
    >
      <Loaded query={requestsQuery} what="permission requests">
        {(requests) =>
          requests.length === 0 ? (
            <SubviewState state="empty" title="No extension is waiting for permission" />
          ) : (
            <SettingRows>
              {requests.map((request) => (
                <SettingRow
                  key={request.id}
                  label={
                    extensions.find((extension) => extension.id === request.extensionId)?.name ??
                    'Removed extension'
                  }
                  hint={
                    <>
                      Wants{' '}
                      {request.resourceKind !== 'path' && request.resourceId === '*' ? (
                        'every capability'
                      ) : (
                        <>
                          {request.resourceKind === 'path' ? 'the folder' : 'the capability'}{' '}
                          <span className="text-code-sm text-foreground">{request.resourceId}</span>
                        </>
                      )}
                      . Counts for every employee in this workspace, with all their tools, while the
                      skill is on.
                      {request.reason ? ` ${request.reason}` : null}
                    </>
                  }
                >
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => review(request, 'denied')}
                    disabled={reviewRequest.isPending}
                  >
                    Deny
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => review(request, 'approved')}
                    disabled={reviewRequest.isPending}
                  >
                    Approve
                  </Button>
                </SettingRow>
              ))}
            </SettingRows>
          )
        }
      </Loaded>
      <FormError error={reviewRequest.error} />
    </Plate>
  );
}
