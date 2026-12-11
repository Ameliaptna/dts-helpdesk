
const Database = require('better-sqlite3');

const db = new Database('./data/helpdesk.sqlite');

const tickets = db.prepare(
  'SELECT * FROM tickets ORDER BY id DESC LIMIT 10'
).all();

console.log('=== DATA TIKET TERAKHIR ===');
console.log(tickets);

const activities = db.prepare(
  'SELECT * FROM activities ORDER BY id DESC LIMIT 10'
).all();

console.log('=== AKTIVITAS TERAKHIR ===');
console.log(activities);

db.close();
