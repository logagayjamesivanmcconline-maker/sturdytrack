const config = require('../config');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
                'August', 'September', 'October', 'November', 'December'];

/* "Today" for the whole API. DEMO_DATE lets the October-2026 sample data behave as the prototype expects. */
function today() {
  return config.demoDate || new Date().toISOString().slice(0, 10);
}

function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/* Closed (already past) · Due soon (within DUE_SOON_DAYS) · Upcoming.
   Matches the labels used by the front end. (The SQL view v_assignments uses a fixed 3-day window
   and different labels, so the API computes the status itself.) */
function assignmentStatus(dueDate, ref = today()) {
  if (dueDate < ref) return 'Closed';
  if (dueDate <= addDays(ref, config.dueSoonDays)) return 'Due soon';
  return 'Upcoming';
}

function longDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
}

module.exports = { today, addDays, assignmentStatus, longDate };
