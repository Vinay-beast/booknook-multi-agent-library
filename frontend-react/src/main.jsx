import React from 'react';
import ReactDOM from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import App from './App';
import './index.css';
import { ModalProvider } from './components/Modal';

const notifications = (
    <Toaster
        position="top-center"
        toastOptions={{
            duration: 3000,
            style: {
                background: '#fff',
                color: '#28241f',
                border: '1px solid #e2dcd3',
                borderRadius: '8px',
                fontSize: '14px',
            },
            success: { iconTheme: { primary: '#a07830', secondary: '#fff' } },
            error: { iconTheme: { primary: '#ef4444', secondary: '#fff' } },
        }}
    />
);

ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
        <HashRouter>
            <ModalProvider notifications={notifications}>
                <App />
            </ModalProvider>
        </HashRouter>
    </React.StrictMode>
);
