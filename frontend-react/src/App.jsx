import { Camera } from 'lucide-react';
import React, { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import useStore from './store/useStore';
import { getToken, getWishlist } from './lib/api';

// Pages
import LoginPage from './pages/LoginPage';
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const HomePage = lazy(() => import('./pages/HomePage'));
const CatalogPage = lazy(() => import('./pages/CatalogPage'));
const CheckoutPage = lazy(() => import('./pages/CheckoutPage'));
const OrdersPage = lazy(() => import('./pages/OrdersPage'));
const ProfilePage = lazy(() => import('./pages/ProfilePage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const SupportPage = lazy(() => import('./pages/SupportPage'));

// Layout components (shown on authenticated pages)
import Navbar from './components/Navbar';
const CartDrawer = lazy(() => import('./components/CartDrawer'));
const BookModal = lazy(() => import('./components/BookModal'));
const ReaderModal = lazy(() => import('./components/ReaderModal'));
const AIChatWidget = lazy(() => import('./components/widgets/AIChatWidget'));
const ShoppingAgentWidget = lazy(() => import('./components/widgets/ShoppingAgentWidget'));
const BookSearchWidget = lazy(() => import('./components/widgets/BookSearchWidget'));

// ---------- Guards ----------
function AuthGuard({ children }) {
    const token = useStore(s => s.token);
    const savedToken = getToken();
    if (!token && !savedToken) return <Navigate to="/" replace />;
    return children;
}

function AdminGuard({ children }) {
    const user = useStore(s => s.user);
    if (user && !user.is_admin) return <Navigate to="/home" replace />;
    return children;
}

function GuestGuard({ children }) {
    const token = useStore(s => s.token);
    const user = useStore(s => s.user);
    if (token) return <Navigate to={user?.is_admin ? '/admin' : '/home'} replace />;
    return children;
}

// ---------- App shell for authenticated pages ----------
function Overlays() {
    const active = useStore(s => s.activeBookId);
    const reader = useStore(s => s.readerBookId);
    const cart = useStore(s => s.cartOpen);
    return (
        <Suspense fallback={null}>
            {cart && <CartDrawer />}
            {active && <BookModal key={active} />}
            {reader && <ReaderModal key={reader} />}
        </Suspense>
    );
}

function Widgets() {
    const chat = useStore(s => s.aiChatOpen);
    const shopping = useStore(s => s.shoppingAgentOpen);
    const [camera, setCamera] = React.useState(false);
    const [visited, setVisited] = React.useState({ chat: false, shopping: false });
    useEffect(() => {
        if (chat || shopping) setVisited(v => ({ chat: v.chat || chat, shopping: v.shopping || shopping }));
    }, [chat, shopping]);
    return <>
        {(chat || visited.chat) && <Suspense fallback={null}><AIChatWidget /></Suspense>}
        {(shopping || visited.shopping) && <Suspense fallback={null}><ShoppingAgentWidget /></Suspense>}
        {camera ? <Suspense fallback={null}><BookSearchWidget /></Suspense> :
            <button title="Visual Book Search" onClick={() => setCamera(true)}
                className="fixed top-20 right-6 z-40 w-12 h-12 bg-brand-soft border border-brand-gold/30 text-brand-gold rounded-full shadow-lg hover:bg-brand-gold/10 hover:border-brand-gold/60 transition flex items-center justify-center widget-btn">
                <Camera className="w-5 h-5" />
            </button>}
    </>;
}
function AppShell({ children }) {
    return (
        <>
            <Navbar />
            <main className="min-h-screen bg-brand-dark pt-16">{children}</main>
            <Overlays />
            <Widgets />
        </>
    );
}

// ---------- Token bootstrap ----------
function TokenBootstrap() {
    const token = useStore(s => s.token);
    const setAuth = useStore(s => s.setAuth);
    const setWishlist = useStore(s => s.setWishlist);
    useEffect(() => {
        if (!token) {
            const saved = getToken();
            if (saved) {
                const cachedUser = (() => { try { return JSON.parse(localStorage.getItem('user_cache') || 'null'); } catch { return null; } })();
                setAuth(saved, cachedUser);
                // Bootstrap wishlist so heart icons show correctly everywhere
                getWishlist(saved).then(data => { if (getToken() === saved) setWishlist(data); }).catch(() => { });
            }
        }
    }, []);
    return null;
}

export default function App() {

    return (
        <>
            <TokenBootstrap />
            <Suspense fallback={<div role="status" className="p-8 text-center">Loading...</div>}>
            <Routes>
                {/* Public */}
                <Route path="/" element={<GuestGuard><LoginPage /></GuestGuard>} />
                <Route path="/register" element={<GuestGuard><RegisterPage /></GuestGuard>} />

                {/* Protected */}
                <Route path="/home" element={<AuthGuard><AppShell><HomePage /></AppShell></AuthGuard>} />
                <Route path="/catalog" element={<AuthGuard><AppShell><CatalogPage /></AppShell></AuthGuard>} />
                <Route path="/checkout" element={<AuthGuard><AppShell><CheckoutPage /></AppShell></AuthGuard>} />
                <Route path="/orders" element={<AuthGuard><AppShell><OrdersPage /></AppShell></AuthGuard>} />
                <Route path="/profile" element={<AuthGuard><AppShell><ProfilePage /></AppShell></AuthGuard>} />
                <Route path="/support" element={<AuthGuard><AppShell><SupportPage /></AppShell></AuthGuard>} />

                {/* Admin */}
                <Route
                    path="/admin"
                    element={
                        <AuthGuard>
                            <AdminGuard>
                                <AdminPage />
                            </AdminGuard>
                        </AuthGuard>
                    }
                />

                {/* Fallback */}
                <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
            </Suspense>
        </>
    );
}
