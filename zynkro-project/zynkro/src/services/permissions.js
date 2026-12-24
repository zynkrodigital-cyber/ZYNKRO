'use strict';
const MODULES = {
  overview: 'Overview', businesses: 'Businesses', cards: 'NFC Cards', sales: 'Sales', qr: 'QR', design: 'Design Studio',
  analytics: 'Analytics', customers: 'Customers', ceo: 'About CEO', visibility: 'Page Visibility', enquiries: 'Enquiries',
  logs: 'Activity Logs', status: 'System Status', settings: 'Settings', admins: 'Admin Management',
};
const LEVELS = { restricted: 0, view: 1, edit: 2, delete: 3 };
const levelOf = (admin, module) => (admin.is_chief ? 3 : Number(admin.permissions?.[module]) || 0);
const effective = (admin) => Object.fromEntries(Object.keys(MODULES).map((m) => [m, levelOf(admin, m)]));
const sanitizePermissions = (input) => Object.fromEntries(Object.keys(MODULES).map((m) => [m, Math.min(3, Math.max(0, parseInt(input?.[m], 10) || 0))]));
module.exports = { MODULES, LEVELS, levelOf, effective, sanitizePermissions };
