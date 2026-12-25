import React, { lazy, Suspense, useEffect, useLayoutEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import useStore from './store/useStore';
import { getWishlist } from './lib/api';
import Modal from './components/Modal';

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
    if (!token) return <Navigate to="/" replace />;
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
    const panel = useStore(s => s.panel);
    const active = useStore(s => s.activeBookId);
    const reader = useStore(s => s.readerBookId);
    const close = useStore(s => s.closePanel);
    const label = { cart: 'Shopping cart', book: 'Book details', reader: 'Book reader' }[panel];
    if (!label) return null;
    return (
        <Suspense fallback={null}>
            <Modal label={label} onClose={() => close(panel)}>
                {panel === 'cart' && <CartDrawer />}
                {active && <BookModal key={active} />}
                {reader && <ReaderModal key={reader} />}
            </Modal>
        </Suspense>
    );
}

const widgets = { chat: AIChatWidget, shopping: ShoppingAgentWidget, camera: BookSearchWidget };
function Widgets() {
    const panel = useStore(s => s.panel);
    const [visited, setVisited] = React.useState({});
    useEffect(() => {
        if (widgets[panel]) setVisited(v => v[panel] ? v : { ...v, [panel]: true });
    }, [panel]);
    useEffect(() => {
        if (!widgets[panel]) return;
        function outside(e) {
            if (!e.target.closest('.assistant-panel, [data-widget-trigger]')) {
                useStore.getState().closePanel(panel);
            }
        }
        document.addEventListener('pointerdown', outside);
        return () => document.removeEventListener('pointerdown', outside);
    }, [panel]);

    return Object.entries(widgets).map(([name, Widget]) => (
        (panel === name || visited[name]) && <Suspense key={name} fallback={null}><Widget /></Suspense>
    ));
}

function AppShell({ children }) {
    const { key, pathname } = useLocation();
    const token = useStore(s => s.token);
    const close = useStore(s => s.closePanel);
    useLayoutEffect(() => {
        window.scrollTo(0, 0);
        return () => close();
    }, [key, close]);

    useEffect(() => {
        const onEscape = e => {
            if (e.key === 'Escape' && !document.querySelector('dialog[open]')) close();
        };
        document.addEventListener('keydown', onEscape);
        return () => document.removeEventListener('keydown', onEscape);
    }, [close]);

    // Home refreshes its own wishlist. Direct catalog links also need saved hearts.
    useEffect(() => {
        if (pathname !== '/catalog') return;
        let active = true;
        const { wishlistIds, setWishlist } = useStore.getState();
        getWishlist(token).then(books => {
            if (active && useStore.getState().wishlistIds === wishlistIds) setWishlist(books);
        }).catch(() => {});
        return () => { active = false; };
    }, [token, pathname]);

    return (
        <>
            <Navbar />
            <main className="min-h-screen pt-[6.75rem] lg:pt-16">{children}</main>
            <Overlays />
            <Widgets />
        </>
    );
}

export default function App() {

    return (
        <>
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
