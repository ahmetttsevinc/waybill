import '@fontsource-variable/archivo/wdth.css';
import './styles/base.css';
import { StrictMode, Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { usePath } from './router.js';

const Landing = lazy(() => import('./landing/Landing.js'));
const Workspace = lazy(() => import('./app/Workspace.js'));

function Root() {
  const path = usePath();
  return <Suspense fallback={null}>{path.startsWith('/app') ? <Workspace path={path} /> : <Landing />}</Suspense>;
}
createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
