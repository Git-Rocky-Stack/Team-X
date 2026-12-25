import { SettingRow, SettingRows } from './setting-row.js';
import { Loaded } from './settings-plate.js';

import { Plate, SubviewState } from '@/components/console/index.js';
import { useCompanyTemplates } from '@/hooks/use-company-portability.js';
import { formatDate, plural } from '@/lib/format.js';

/** Templates on this machine. They are used from the workspace switcher. */
export function TemplatesPlate() {
  const templatesQuery = useCompanyTemplates();
  return (
    <Plate title="Templates">
      <Loaded query={templatesQuery} what="templates">
        {(templates) =>
          templates.length === 0 ? (
            <SubviewState
              state="empty"
              title="No templates yet"
              description="Save a workspace as a template, or import one. New workspaces can then start from it."
            />
          ) : (
            <SettingRows>
              {templates.map((template) => (
                <SettingRow
                  key={template.packagePath}
                  label={template.company.name}
                  hint={
                    <>
                      <p>
                        {[
                          plural(template.employeeCount, 'employee'),
                          plural(template.runtimeProfileCount, 'runtime'),
                          plural(template.routineCount, 'routine'),
                          plural(template.extensionCount, 'extension'),
                          plural(template.starterAssetCount, 'starter file'),
                        ].join(', ')}
                      </p>
                      <p>{template.packagePath}</p>
                    </>
                  }
                >
                  <span className="text-caption text-muted-foreground">
                    Saved {formatDate(template.manifest.exportedAt)}
                  </span>
                </SettingRow>
              ))}
            </SettingRows>
          )
        }
      </Loaded>
    </Plate>
  );
}
