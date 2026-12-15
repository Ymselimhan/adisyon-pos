import React, { createContext, useContext, useEffect, useState } from 'react';
import { io } from 'socket.io-client';

const SocketContext = createContext();

export const useSocket = () => useContext(SocketContext);

export const SocketProvider = ({ children }) => {
    const [socket, setSocket] = useState(null);
    const [isConnected, setIsConnected] = useState(false);

    useEffect(() => {
        if (import.meta.env.VITE_DEMO_MODE === '1') {
            const listeners = {};
            const mockSocket = {
                connected: true,
                on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
                off(ev, fn) { if (listeners[ev]) listeners[ev] = listeners[ev].filter(f => f !== fn); },
                emit() {},
                connect() {},
                disconnect() {},
                _trigger(ev, payload) { (listeners[ev] || []).forEach(fn => { try { fn(payload); } catch (_) {} }); }
            };
            window.__demoSocket = mockSocket;
            setSocket(mockSocket);
            setIsConnected(true);
            return () => { window.__demoSocket = null; };
        }
        // Sunucuya bağlan (Vite/Proxy üzerinden veya direkt /)
        const socketInstance = io('/', {
            path: '/socket.io',
            reconnectionAttempts: Infinity, // Tablet uyusa bile bağlantıyı asla pes etmeden yeniden dener
            reconnectionDelay: 1000,
            reconnectionDelayMax: 5000,
            timeout: 10000
        });

        socketInstance.on('connect', () => {
            console.log('✅ WebSocket Connected');
            setIsConnected(true);
            const token = localStorage.getItem('token');
            if (token) {
                socketInstance.emit('registerSession', { token });
            }
        });

        socketInstance.on('forceLogout', () => {
            localStorage.removeItem('token');
            localStorage.removeItem('authToken');
            localStorage.removeItem('currentUser');
            window.location.replace('/login?reason=session_expired');
        });

        socketInstance.on('forceReload', () => {
            window.location.reload();
        });

        socketInstance.on('disconnect', () => {
            console.log('❌ WebSocket Disconnected');
            setIsConnected(false);
        });

        // Tablet uykudan uyandığında veya internet geri geldiğinde anında yeniden bağlan
        const handleWakeUp = () => {
            if (document.visibilityState === 'visible') {
                if (socketInstance && !socketInstance.connected) {
                    console.log('📱 Cihaz uyandı, WebSocket yeniden bağlanıyor...');
                    socketInstance.connect();
                }
            }
        };

        const registerCurrentSession = () => {
            const token = localStorage.getItem('token');
            if (token && socketInstance.connected) {
                socketInstance.emit('registerSession', { token });
            }
        };

        document.addEventListener('visibilitychange', handleWakeUp);
        window.addEventListener('focus', handleWakeUp);
        window.addEventListener('online', handleWakeUp);
        window.addEventListener('auth-login', registerCurrentSession);

        setSocket(socketInstance);

        return () => {
            document.removeEventListener('visibilitychange', handleWakeUp);
            window.removeEventListener('focus', handleWakeUp);
            window.removeEventListener('online', handleWakeUp);
            window.removeEventListener('auth-login', registerCurrentSession);
            if (socketInstance) socketInstance.disconnect();
        };
    }, []);

    return (
        <SocketContext.Provider value={{ socket, isConnected }}>
            {children}
        </SocketContext.Provider>
    );
};
