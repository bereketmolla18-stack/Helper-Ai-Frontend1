# Helper

AI study assistant for students, developed by Bereket.
React (Vite) + Node.js/Express + MongoDB + Google Gemini.

## Folders
- `frontend/`: the React website
- `backend/`: the Node.js/Express server and MongoDB integration

Keep both folders side by side inside `helper`.

## What you need
- Node.js 20.19+ or 22.12+  (https://nodejs.org)
- A MongoDB database (MongoDB Atlas or a local MongoDB server)
- A Gemini API key (https://aistudio.google.com)

## Setup, step by step
1. **Install** (inside the `helper` folder): `npm run install:all`
2. **Database:** create a MongoDB database and copy `backend/.env.example` to `backend/.env`.
   Set `MONGODB_URI` to your connection string and choose a database with `MONGODB_DATABASE`.
   Generate a random `SESSION_SECRET` using the command in the example file.
   The database URI and session secret stay in `backend/.env`; never put them in the frontend or upload them to GitHub.
3. **Frontend environment:** copy `frontend/.env.example` to `frontend/.env`. No database credentials belong there.
4. **Accounts:** students can register and log in with email and password. Phone login and password-reset emails need separate SMS/email services and are not enabled.
5. **Run** in two terminals: `npm run dev:backend` and `npm run dev:frontend`
6. Open http://localhost:5173

You can try free (guest) mode with only the Gemini key.

The backend creates MongoDB collections and indexes automatically: `users`, `courses`, `files`, `chats`, `messages`, and `reminders`. Uploaded file contents are stored in MongoDB GridFS. This code change does not copy existing records from a Supabase project; migrate any existing data separately before switching users over.

## Put it online (example: Render, "Web Service")
- Build command: `npm run install:all && npm run build`
- Start command: `npm start`
- Add the backend variables, including `MONGODB_URI` and a long random `SESSION_SECRET`, plus `TRUST_PROXY=1`.
- Set `CLIENT_ORIGIN` to your website address.

## Where to change things
| Want to change | File |
|---|---|
| Colors and design | `frontend/src/styles.css` |
| Welcome and introduction text | `frontend/src/pages/Start.jsx` |
| Chat, voice, flashcards, quiz | `frontend/src/pages/Chat.jsx` |
| Courses, files, reminders | `frontend/src/pages/Study.jsx` |
| AI instructions and AI company | `backend/src/ai.js` |
| Models (Easy / Hard) | `backend/.env` |
| File size limits | `backend/src/config.js` |

## Good to know
- Files: PDF, PPTX, PNG, JPG, WEBP; 10 MB each, 3 per message. Old `.ppt` must be saved as `.pptx`.
  From PowerPoint only the text is read; save as PDF if the pictures matter.
- Voice uses the browser. Chrome and Edge work best. Some languages (for example Amharic) may have no voice on a device.
- Reminders alert while Helper is open. Use the "Calendar" button for alerts when it is closed.
- **Age rule:** Google's Gemini API terms do not allow apps directed to, or likely used by, people under 18.
  The "I am 18 or older" box does not by itself guarantee this. If younger students will use Helper, change the AI provider.
- **Privacy:** on Gemini's free tier, Google may use what is sent to improve its products.
- Check current Gemini free limits in Google AI Studio.

## Test
`npm test`
