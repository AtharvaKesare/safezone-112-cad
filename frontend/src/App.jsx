import React, { useState, useEffect } from 'react';
import PoliceLogin from './components/PoliceLogin';
import PoliceDashboard from './components/PoliceDashboard';
import OfficerEnrollment from './components/OfficerEnrollment';
import './App.css';

export default function App() {
  const [officerData, setOfficerData] = useState(null);
  const [currentView, setCurrentView] = useState('LOGIN'); // 'LOGIN' | 'ENROLLMENT' | 'DASHBOARD'
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const stored = localStorage.getItem('safezone_officer');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        if (parsed && parsed.token && parsed.officer) {
          setOfficerData(parsed);
          setCurrentView('DASHBOARD');
        } else {
          localStorage.removeItem('safezone_officer');
          setCurrentView('LOGIN');
        }
      } catch (e) {
        localStorage.removeItem('safezone_officer');
        setCurrentView('LOGIN');
      }
    } else {
      setCurrentView('LOGIN');
    }
    setLoading(false);
  }, []);

  const handleLoginSuccess = (data) => {
    setOfficerData(data);
    setCurrentView('DASHBOARD');
  };

  const handleLogout = () => {
    localStorage.removeItem('safezone_officer');
    setOfficerData(null);
    setCurrentView('LOGIN');
  };

  const handleOpenEnrollment = () => {
    setCurrentView('ENROLLMENT');
  };

  const handleBackToLogin = () => {
    setCurrentView('LOGIN');
  };

  if (loading) {
    return <div className="loading-screen">Loading CAD System...</div>;
  }

  if (currentView === 'DASHBOARD' && officerData) {
    return (
      <div className="safezone-app">
        <PoliceDashboard officerData={officerData} onLogout={handleLogout} />
      </div>
    );
  }

  if (currentView === 'ENROLLMENT') {
    return (
      <div className="safezone-app">
        <OfficerEnrollment
          onBackToLogin={handleBackToLogin}
          authToken={officerData?.token || null}
        />
      </div>
    );
  }

  return (
    <div className="safezone-app">
      <PoliceLogin
        onLoginSuccess={handleLoginSuccess}
        onOpenEnrollment={handleOpenEnrollment}
      />
    </div>
  );
}
