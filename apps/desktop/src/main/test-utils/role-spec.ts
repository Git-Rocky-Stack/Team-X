import type { RoleFrontmatter, RoleSpec } from '@team-x/shared-types';

/** A valid officer role; override what the test is about. */
export function makeRoleSpec(
  frontmatter: Partial<RoleFrontmatter> = {},
  file: Partial<Omit<RoleSpec, 'frontmatter'>> = {},
): RoleSpec {
  const id = frontmatter.id ?? 'chief-marketing-officer';
  return {
    frontmatter: {
      id,
      name: 'Chief Marketing Officer',
      level: 'officer',
      reports_to: [],
      manages: [],
      preferred_model_tier: 'high',
      preferred_providers: [],
      fallback_providers: [],
      preferred_context_window: 200000,
      tools_allowed: [],
      tools_denied: [],
      decision_authority: 'final',
      escalates_to: [],
      kpis: [],
      cadences: [],
      output_format: 'exec_brief',
      capabilities: [],
      temperature: 0.4,
      license: 'MIT',
      author: 'Strategia-X',
      version: '1.0.0',
      ...frontmatter,
    },
    body: '# Role',
    sourcePath: 'C:/repo/role-packs/strategia-official/roles/officer/cmo.md',
    sha256: `sha-${id}`,
    ...file,
  };
}
