import { matchRoutes } from 'react-router-dom';
import { routes } from '@/app/router';

function routeAt(path: string) {
  const matches = matchRoutes(routes, path);
  expect(matches).not.toBeNull();
  return (matches!.find((match) => match.pathnameBase === path || match.pathname === path) ?? matches![matches!.length - 1]).route;
}

describe('SuperAdmin administration routes', () => {
  it.each([
    '/admin/org',       // Faculty / unit management
    '/admin/people',    // People management and Excel import
    '/admin/permissions', // Permission control
    '/admin/template/1',
    '/drafting',        // On-behalf drafting
  ])('keeps %s registered', (path) => {
    expect(routeAt(path)).toBeTruthy();
  });

  it('grants SuperAdmin access to people and on-behalf drafting without removing other admins', () => {
    const peopleElement = routeAt('/admin/people').element as React.ReactElement<{ roles: string[] }>;
    const draftingElement = routeAt('/drafting').element as React.ReactElement<{ roles: string[] }>;
    expect(peopleElement.props.roles).toEqual(expect.arrayContaining(['super_admin', 'admin']));
    expect(peopleElement.props.roles).toContain('super_admin');
    expect(draftingElement.props.roles).toContain('super_admin');

    const permissionsElement = routeAt('/admin/permissions').element as React.ReactElement<{ roles: string[] }>;
    // Permissions is nested inside the admin guard; its inner guard is SuperAdmin-only.
    expect(permissionsElement.props.roles).toContain('super_admin');
  });
});
