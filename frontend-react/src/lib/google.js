import firebaseConfig from '../config/firebase.json';
import { loadScript } from './sdk';

let auth;
let pending;

export function loadGoogle() {
    if (!pending) {
        pending = initializeGoogle().catch(error => {
            pending = null; // A network failure during warmup must not block a later attempt.
            throw error;
        });
    }
    return pending;
}

async function initializeGoogle() {
    const base = 'https://www.gstatic.com/firebasejs/9.6.7/';
    // Download both scripts together, but always execute the app SDK first.
    if (!window.firebase && !document.getElementById('firebase-auth-preload')) {
        const link = document.createElement('link');
        link.id = 'firebase-auth-preload';
        link.rel = 'preload';
        link.as = 'script';
        link.href = base + 'firebase-auth-compat.js';
        document.head.appendChild(link);
    }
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
    // Let Firebase restore its state while the form is visible. Only a click opens Google.
    auth = window.firebase.auth();
    return auth;
}

export async function googleIdToken(onReady) {
    // When preloaded, start the popup synchronously during the user's click.
    const client = auth ?? await loadGoogle();
    const provider = new window.firebase.auth.GoogleAuthProvider();
    onReady?.();
    const result = await client.signInWithPopup(provider);
    return result.user.getIdToken();
}
