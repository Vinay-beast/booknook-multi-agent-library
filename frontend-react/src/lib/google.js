import firebaseConfig from '../config/firebase.json';
import { loadScript } from './sdk';

export async function loadGoogle() {
    const base = 'https://www.gstatic.com/firebasejs/9.6.7/';
    if (!window.firebase) await loadScript(base + 'firebase-app-compat.js');
    if (!window.firebase.auth) await loadScript(base + 'firebase-auth-compat.js');
    if (window.firebase && !window.firebase.apps?.length) {
        window.firebase.initializeApp({
            apiKey: import.meta.env.VITE_FIREBASE_API_KEY || firebaseConfig.apiKey,
            authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || firebaseConfig.authDomain,
            projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || firebaseConfig.projectId,
            storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || firebaseConfig.storageBucket,
            messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || firebaseConfig.messagingSenderId,
            appId: import.meta.env.VITE_FIREBASE_APP_ID || firebaseConfig.appId,
        });
    }
}
