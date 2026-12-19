import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import {
  readStoredStructure,
  writeStoredStructure,
  clearStoredStructure,
  readSessionUser,
  readSessionToken,
  writeSessionAuth,
  clearSessionAuth,
} from '../storage/authStorage';
import { apiRequest } from '../services/api';
import { getSocketClient } from '../services/socket';

const SessionContext = createContext(null);

export function SessionProvider({ children }) {
  const [structure, setStructure] = useState(() => readStoredStructure());
  const [user, setUser] = useState(() => readSessionUser());
  const [token, setToken] = useState(() => readSessionToken());
  const [villes, setVilles] = useState([]);
  const [realtimeTick, setRealtimeTick] = useState(0);

  useEffect(() => {
    const activeToken = token || readSessionToken();
    if (!structure?.id || !activeToken) return;

    const socket = getSocketClient();

    const onConnect = () => {
      socket.emit('join:structure', {
        structureId: structure.id,
        ville: user?.ville || null,
      });
    };

    if (socket.connected) {
      onConnect();
    }
    socket.on('connect', onConnect);

    const handleEvent = (payload) => {
      if (!payload?.structureId || String(payload.structureId) === String(structure.id)) {
        setRealtimeTick((n) => n + 1);
      }
    };

    const events = [
      'stock:mis_a_jour',
      'vente:creee',
      'appro:cree',
      'rebut:effectue',
      'produit:mis_a_jour',
      'produit:visibilite',
      'tarif:mis_a_jour',
      'structure:mise_a_jour',
    ];

    events.forEach((evt) => socket.on(evt, handleEvent));

    return () => {
      socket.off('connect', onConnect);
      events.forEach((evt) => socket.off(evt, handleEvent));
    };
  }, [structure?.id, user?.ville, token]);

  const connecterStructure = useCallback(async ({ nom, mdp }) => {
    const res = await apiRequest('/auth/structure', {
      method: 'POST',
      body: JSON.stringify({ nom, mdp }),
    });
    writeStoredStructure(res.structure);
    setStructure(res.structure);
    return res.structure;
  }, []);

  const connecterUtilisateur = useCallback(
    async ({ nom, mot_de_passe }) => {
      const res = await apiRequest('/auth/utilisateur', {
        method: 'POST',
        body: JSON.stringify({
          nom,
          mot_de_passe,
          structure_id: structure?.id || null,
        }),
      });
      writeSessionAuth({ utilisateur: res.utilisateur, token: res.token });
      setUser(res.utilisateur ?? null);
      setToken(res.token ?? null);
      return res.utilisateur;
    },
    [structure?.id]
  );

  const deconnecterUtilisateur = useCallback(() => {
    clearSessionAuth();
    setUser(null);
    setToken(null);
  }, []);

  const changerStructure = useCallback(() => {
    clearSessionAuth();
    clearStoredStructure();
    setUser(null);
    setToken(null);
    setStructure(null);
    setVilles([]);
  }, []);

  const rafraichirVilles = useCallback(async () => {
    const activeToken = token || readSessionToken();
    if (!structure?.id || !activeToken) {
      setVilles([]);
      return;
    }
    try {
      const list = await apiRequest('/structures/villes');
      setVilles(Array.isArray(list) ? list : []);
    } catch {
      setVilles([]);
    }
  }, [structure?.id, token]);

  useEffect(() => {
    rafraichirVilles();
  }, [rafraichirVilles]);

  useEffect(() => {
    if (!structure?.id) return;
    const socket = getSocketClient();

    socket.emit('join:structure', {
      structureId: structure.id,
      ville: user?.ville || null,
    });

    const handleEvent = (payload) => {
      if (!payload?.structureId || String(payload.structureId) === String(structure.id)) {
        setRealtimeTick((n) => n + 1);
      }
    };

    const events = [
      'stock:mis_a_jour',
      'vente:creee',
      'appro:cree',
      'rebut:effectue',
      'produit:mis_a_jour',
      'produit:visibilite',
      'tarif:mis_a_jour',
    ];

    events.forEach((evt) => socket.on(evt, handleEvent));

    return () => {
      events.forEach((evt) => socket.off(evt, handleEvent));
    };
  }, [structure?.id, user?.ville]);

  return (
    <SessionContext.Provider
      value={{
        structure,
        user,
        token,
        villes,
        realtimeTick,
        connecterStructure,
        connecterUtilisateur,
        deconnecterUtilisateur,
        changerStructure,
        rafraichirVilles,
      }}
    >
      {children}
    </SessionContext.Provider>
  );
}

export function useSession() {
  return useContext(SessionContext);
}