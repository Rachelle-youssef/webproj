// Workspace navigation shared by the sidebar and the command palette.
// Routes and role rules are the same ones app.js already enforces.
export const ROLE_LABELS = {
  donor: 'Donor',
  recipient: 'Patient',
  hospital: 'Hospital',
  admin: 'Admin'
};

const ROLE_MENUS = {
  donor: [
    { label: 'Blood donations', path: 'donor', icon: 'droplet', group: 'Give' },
    { label: 'Medicine donations', path: 'donor-medicines', icon: 'pill', group: 'Give' }
  ],
  recipient: [
    { label: 'Blood requests', path: 'requests', icon: 'droplet', group: 'Care' },
    { label: 'Medicines', path: 'medicines', icon: 'pill', group: 'Care' }
  ],
  hospital: [
    { label: 'Blood requests', path: 'requests', icon: 'droplet', group: 'Care' },
    { label: 'Medicines', path: 'medicines', icon: 'pill', group: 'Care' }
  ],
  admin: [
    { label: 'Blood coordination', path: 'admin', icon: 'heart-pulse', group: 'Operations' },
    { label: 'Medicine review', path: 'admin-medicines', icon: 'clipboard', group: 'Operations' },
    { label: 'Medicine appeals', path: 'admin-calls', icon: 'megaphone', group: 'Operations' },
    { label: 'Blood inventory', path: 'admin-stock', icon: 'droplets', group: 'Inventory' },
    { label: 'Medicine inventory', path: 'admin-inventory', icon: 'package', group: 'Inventory' },
    { label: 'Scan medicine QR', path: 'admin-scanner', icon: 'scan-line', group: 'Inventory' },
    { label: 'Accounts', path: 'admin-users', icon: 'users', group: 'Governance' },
    { label: 'Audit history', path: 'admin-audit', icon: 'history', group: 'Governance' }
  ]
};

export function menuFor(role) {
  const overview = {
    label: role === 'admin' ? 'Command center' : 'Overview',
    path: 'overview',
    icon: 'layout',
    group: 'Workspace'
  };
  const shared = [
    { label: 'Request map', path: 'map', icon: 'map', group: 'Community' },
    { label: 'Notifications', path: 'notifications', icon: 'bell', group: 'Community' },
    { label: 'Community feed', path: 'feed', icon: 'rss', group: 'Community' },
    { label: 'My account', path: 'account', icon: 'user', group: 'Community' }
  ];
  return [overview, ...(ROLE_MENUS[role] || []), ...shared];
}
