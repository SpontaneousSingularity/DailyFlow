# DailyFlow — React + JavaScript + Node.js + MongoDB

This is a new MERN-style foundation replacing the earlier Django/SQLite prototype. It retains the intended daily-planning workflow and the CEO-only PDF reporting direction.

## Requirements
- Windows 10/11
- Node.js LTS (includes npm)
- MongoDB Community Server running locally, or a MongoDB connection string
- Internet access for the first `npm install`

## First-time setup
1. Install Node.js LTS and MongoDB Community Server.
2. Extract this folder to a stable location, e.g. `D:\DailyFlow`.
3. Double-click `setup.bat`.
4. Edit `backend\.env`: set a long random `JWT_SECRET`, and change `ADMIN_PASSWORD`.
5. Open a terminal in `backend` and run `npm run seed` once to create the initial admin account.
6. Double-click `start.bat`.

Open `http://localhost:5173`. The API runs on port 5000 and MongoDB defaults to `mongodb://127.0.0.1:27017/dailyflow`.

## Office network access
The React dev server and API bind to all interfaces for LAN testing. Set `CLIENT_ORIGIN` in `backend/.env` to the actual frontend origin(s). Configure Windows Firewall for the required ports only on the private company network. For production, build the frontend (`cd frontend && npm run build`) and serve its `dist` folder through a proper web server/reverse proxy with HTTPS. Do not expose MongoDB (27017) to employee devices or the public internet.

## Current implementation
- React + JavaScript interface
- Express API + MongoDB/Mongoose
- Login with hashed passwords and JWT sessions
- Roles: employee, manager, admin, CEO
- Daily task entry with custom text and common task suggestions
- Planned minutes, optional start/end, category, people and project
- Employee task listing, adding, editing and deletion
- Admin employee management (create/edit/deactivate accounts, roles and departments)
- Admin daily sheet dashboard with date/employee filters and manual lock/unlock controls
- Explicit manual unlock overrides the 10:30 AM automatic lock for that date
- 10:30 AM Asia/Kolkata auto-lock check and admin lock/unlock API
- Lightweight project directory
- CEO-role-only PDF report endpoint (`/api/reports/ceo.pdf`)
- API health endpoint (`/api/health`)

## Important limitations / next build steps
This is a working foundation, not the complete production system. Custom manager access grants, action register, weekly/monthly AI insights, CEO email delivery, report history, robust audit logs, leave calendars, and production deployment hardening remain to be implemented. The 10:30 lock is enforced by the API as well as a server scheduler; server clock/time-zone configuration should be verified before live use. The CEO report is a factual planning summary and does not fabricate AI insights. Email delivery is not included yet.

## Initial admin
Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `backend/.env`, then run `npm run seed` from the backend folder. The seed is idempotent and does not overwrite an existing account's password. Change the password through a secure account-management flow before wider rollout; password reset UI is not yet included.

## Useful commands
- Backend: `cd backend && npm run dev`
- Frontend: `cd frontend && npm run dev`
- Frontend production build: `cd frontend && npm run build`
- Initial admin: `cd backend && npm run seed`
\n## Admin testing workflow\n1. Sign in with an admin account.\n2. Open Employee management and create demo employee accounts.\n3. Open Sheet dashboard, choose a date and one employee, then unlock the sheet.\n4. Add, edit or delete tasks for that selected employee. Manual unlock remains in effect for that date until an admin locks it again; the scheduler will not re-lock a manually overridden date.\n
## Historical data import and export
- Admins can use **Sheet dashboard → Historical data · Import & export**.
- Import a CSV with required columns `date`, `employeeName` (or `employeeEmail`), `title`, and `plannedMinutes`. Dates must be `YYYY-MM-DD`; minutes must be whole numbers from 1 to 1440.
- Optional columns: `department`, `category`, `startTime`, `endTime`, `withPeople`, `status`, `projectNumber`, `projectTitle`.
- Employee records must already exist in Employee management. The importer matches by email when provided, otherwise by employee name. Inactive accounts are rejected.
- Import previews the selected file, skips exact duplicate tasks, and reports invalid rows. Imported historical tasks are inserted even if their planning dates are locked.
- Export supports the full history or a date range, and follows the selected employee filter when one is selected. CSV includes employee, department, date, task, planned minutes, category, time, status and project details.
- The import API accepts up to 10,000 records per batch. Back up MongoDB before a large historical import.
- A sample file is included as `DailyFlow_Import_Template.csv`.
