# Medi

Medi handles appointment requests and live video consultations.

| Directory | Responsibility |
| --- | --- |
| `frontend` | Patient registration, appointment requests, and the online consultation inbox |
| `dashboard` | Admin management and the doctor’s consultation scheduling and video room |
| `backend` | Express API, MongoDB records, and Socket.IO signaling and chat |

## Run a virtual consultation locally

1. Start the backend from `backend` with `npm start`. It uses `backend/config/config.env` and requires a MongoDB connection and JWT configuration.
2. In separate terminals, run `npm run dev -- --port 5173` from `frontend` and `npm run dev -- --port 5174` from `dashboard`. Install dependencies in each directory first if needed.
3. Sign in as a doctor in the dashboard, then schedule a consultation for a registered patient using their email.
4. Sign in as that patient and open **Online Consultation → My Consultations**. Join from both apps. Either participant can select **Start Camera** to share their camera and microphone. The other participant can watch with their camera off or select **Start Camera** to share theirs. Chat is available as soon as the room connects.
5. The doctor can select **End Consultation** to close the session for both participants. **Leave** exits the room without closing the consultation.

### Create demo login accounts

If you need a doctor and admin for a demo, set `MONGO_URI` in `backend/config/config.env` to your test MongoDB server or cluster. From the project root, run `node --env-file=backend/config/config.env backend/scripts/createDemoAccounts.js`. This uses the same `Appointment_Management_System` database as the backend. Save the credentials printed in the terminal. The command skips existing demo email addresses. Register the patient through the patient site.

The development servers default to `http://localhost:4000` for the API and Socket.IO. Production builds use the same origin as each web app by default. A reverse proxy forwards those requests to the backend. To use a different backend origin, set `VITE_API_URL` before building. Set `FRONTEND_URL` and `DASHBOARD_URL` on the backend to the exact web origins.

If video must work across networks that block direct peer connections, configure a TURN relay. Both apps accept an optional `VITE_ICE_SERVERS` JSON array of WebRTC ICE server entries. Vite exposes these values to browsers, so use credentials intended for clients.

For an Oracle VM with a public IP and no domain, see the [deployment instructions](deploy/README.md).
