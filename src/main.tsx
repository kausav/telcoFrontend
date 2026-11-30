import {createRoot} from 'react-dom/client';
import {BrowserRouter} from 'react-router-dom';
import {ToastContainer} from 'react-toastify';
import 'react-toastify/dist/ReactToastify.css';
import App from './App.tsx';
import { captureSessionFromUrl } from './lib/session';
import { SessionGate } from './session/SessionGate';
import './index.css';

// The ModelOS platform opens Source with the user's session token in the address; take it out of the address before anything renders.
captureSessionFromUrl();

// The addresses live under the deployment prefix: Vite's base ("/source/" in a build, "/" in development).
const basename = import.meta.env.BASE_URL.replace(/\/+$/, '') || '/';

createRoot(document.getElementById('root')!).render(
  <BrowserRouter basename={basename}>
    <SessionGate>
      <App />
    </SessionGate>
    <ToastContainer position="top-right" autoClose={4000} limit={4} newestOnTop pauseOnFocusLoss={false} theme="dark" />
  </BrowserRouter>,
);
