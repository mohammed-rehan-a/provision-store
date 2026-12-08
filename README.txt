Provision Store — Full-Stack App

How to run:
1. Run `node server.js` (or `npm start`) in this folder.
2. Open http://localhost:3000 in your browser (Chrome recommended).
3. Data is persisted on the server in `data/store.json`.

Modes & Real-Time Notifications:
- Buyer Mode (default): Browse items, build named baskets, and place orders. The "Add an item" form and admin controls are hidden in Buyer Mode and blocked by the server API.
- Admin Mode: Click "Admin Login" (default PIN: 1234) to add/edit/delete items, update rates, toggle stock, manage orders, and configure store settings.
- Live Order Notifications: When logged in as Admin, incoming buyer orders trigger an instant alert banner, notification bell badge, sound chime, and optional browser desktop notification in real time via Server-Sent Events (/api/admin/events).
