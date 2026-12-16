import { useEffect, useState } from 'react';
import api from '../api/api';
import { AuthContext } from './authContextInstance';

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('vnua_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [loading, setLoading] = useState(() =>
    Boolean(localStorage.getItem('vnua_token') && !localStorage.getItem('vnua_user'))
  );

  useEffect(() => {
    const token = localStorage.getItem('vnua_token');
    if (!token || user) return;

    let cancelled = false;
    api
      .get('/auth/me')
      .then((res) => {
        if (cancelled) return;
        setUser(res.data.data);
        localStorage.setItem('vnua_user', JSON.stringify(res.data.data));
      })
      .catch(() => {
        if (cancelled) return;
        localStorage.removeItem('vnua_token');
        localStorage.removeItem('vnua_user');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [user]);

  const login = async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    const { token, user: loggedUser } = res.data.data;
    localStorage.setItem('vnua_token', token);
    localStorage.setItem('vnua_user', JSON.stringify(loggedUser));
    setUser(loggedUser);
    return loggedUser;
  };

  const logout = () => {
    localStorage.removeItem('vnua_token');
    localStorage.removeItem('vnua_user');
    setUser(null);
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}
