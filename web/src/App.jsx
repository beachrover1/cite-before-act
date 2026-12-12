import React, { useEffect, useState, useCallback } from 'react';
import { api } from './api.js';
import Home from './components/Home.jsx';
import AuditView from './components/AuditView.jsx';
import { Icon } from './meta.jsx';

const parse = () => {
  const m = /^#\/(audit|report)\/([a-z0-9-]+)$/.exec(window.location.hash);
  return m ? { view: m[1], id: m[2] } : { view: 'home' };
};

export default function App() {
  const [route, setRoute] = useState(parse);
  const [config, setConfig] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => { api.config().then(setConfig).catch(() => setError('The audit server is not reachable. Start it with "npm run dev".')); }, []);
  const go = useCallback((hash) => { window.location.hash = hash; window.scrollTo(0, 0); }, []);

  if (error) return <div className="fatal"><Icon name="alert" size={22} /><p>{error}</p></div>;
  if (!config) return <div className="fatal"><div className="spinner" /></div>;
  return route.view === 'home'
    ? <Home config={config} go={go} />
    : <AuditView key={`${route.view}:${route.id}`} config={config} auditId={route.view === 'audit' ? route.id : null} reportId={route.view === 'report' ? route.id : null} go={go} />;
}
