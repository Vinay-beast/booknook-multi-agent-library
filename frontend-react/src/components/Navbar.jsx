import BookCover from './BookCover';
import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ShoppingCart, Bell, Camera, ChevronDown, LogOut, Settings, Package } from 'lucide-react';
import Brand from './Brand';
import toast from 'react-hot-toast';
import useStore from '../store/useStore';
import { getMyGifts, claimSpecificGift, markAllGiftsRead } from '../lib/api';

export default function Navbar() {
    const location = useLocation();
    const navigate = useNavigate();
    const user = useStore(s => s.user);
    const token = useStore(s => s.token);
    const cart = useStore(s => s.cart);
    const toggleCart = useStore(s => s.toggleCart);
    const logout = useStore(s => s.logout);
    const panel = useStore(s => s.panel);
    const toggle = useStore(s => s.togglePanel);
    const close = useStore(s => s.closePanel);
    const menuOpen = panel === 'account';
    const giftOpen = panel === 'gifts';
    const [gifts, setGifts] = useState([]);
    const [claimingId, setClaimingId] = useState(null);
    const menuRef = useRef(null);
    const giftRef = useRef(null);

    const cartQty = cart.reduce((s, c) => s + c.qty, 0);
    const isActive = path => location.pathname === path;

    const giftCount = gifts.filter(gift => !gift.read_at).length;
    useEffect(() => {
        if (!token) return;
        let active = true;
        getMyGifts(token).then(list => { if (active) setGifts(list); }).catch(() => {});
        return () => { active = false; };
    }, [token]);

    // When dropdown opens, mark all as read → badge goes to 0
    useEffect(() => {
        if (!giftOpen || !token || !giftCount) return;
        markAllGiftsRead(token)
            .then(() => {
                setGifts(prev => prev.map(g => ({ ...g, read_at: g.read_at || new Date().toISOString() })));
            })
            .catch(() => { });
    }, [giftOpen, token, giftCount]);

    async function handleClaimGift(giftId) {
        setClaimingId(giftId);
        try {
            await claimSpecificGift(token, giftId);
            // Re-fetch to get accurate count from server
            const updatedList = await getMyGifts(token);
            setGifts(updatedList);
            if (!updatedList.some(g => g.id === giftId && g.recipient_user_id)) throw new Error('Gift could not be claimed');
            window.dispatchEvent(new Event('library-updated'));
            toast.success('Book added to your library!');
        } catch (e) {
            toast.error(e.message || 'Failed to claim gift');
        } finally {
            setClaimingId(null);
        }
    }

    // Close dropdowns on outside click
    useEffect(() => {
        if (!menuOpen && !giftOpen) return;
        const ref = menuOpen ? menuRef : giftRef;
        function handle(e) {
            if (!ref.current?.contains(e.target)) close(panel);
        }
        document.addEventListener('pointerdown', handle);
        document.addEventListener('focusin', handle);
        return () => {
            document.removeEventListener('pointerdown', handle);
            document.removeEventListener('focusin', handle);
        };
    }, [menuOpen, giftOpen, close, panel]);

    function handleLogout() {
        logout();
        navigate('/');
        toast.success('Signed out');
    }

    const navLinks = [
        { path: '/home', label: 'Library' },
        { path: '/catalog', label: 'Catalog' },
        { path: '/orders', label: 'Orders' },
        { path: '/support', label: 'Support' },
    ];

    return (
        <nav aria-label="Main navigation" className="fixed inset-x-0 top-0 z-30 bg-white border-b border-line">
            <div className="max-w-7xl mx-auto px-2 min-[375px]:px-3 sm:px-7 flex flex-wrap items-center lg:gap-8">
                <Link to="/home" className="flex h-16 items-center shrink-0"><Brand /></Link>
                <div className="order-last lg:order-none w-full lg:w-auto flex justify-between lg:gap-1">
                    {[...navLinks, ...(user?.is_admin ? [{ path: '/admin', label: 'Admin' }] : [])].map(({ path, label }) => (
                        <Link key={path} to={path} aria-current={isActive(path) ? 'page' : undefined}
                            className={`px-1 sm:px-4 h-11 lg:h-16 inline-flex items-center border-b-2 text-xs min-[350px]:text-[13px] sm:text-sm font-medium transition-colors ${isActive(path) ? 'border-brand-rust text-brand-rust' : 'border-transparent text-muted hover:text-ink'}`}>
                            {label}
                        </Link>
                    ))}
                </div>
                <div className="flex items-center sm:gap-1 ml-auto max-[359px]:[&_.icon-btn]:w-9">
                    <button className="icon-btn" title="Visual book search" aria-label="Visual book search"
                        data-widget-trigger aria-expanded={panel === 'camera'} onClick={() => toggle('camera')}>
                        <Camera />
                    </button>
                    <div className="relative" ref={giftRef}>
                        <button className="icon-btn" title="Gifts" aria-label="Gifts"
                            aria-expanded={giftOpen} onClick={() => toggle('gifts')}>
                            <Bell />
                            {giftCount > 0 && (
                                <span className="badge-count">
                                    {giftCount > 9 ? '9+' : giftCount}
                                </span>
                            )}
                        </button>
                        {giftOpen && (
                            <div className="fixed right-3 top-[6.75rem] sm:absolute sm:right-0 sm:top-full sm:mt-3 w-[min(20rem,calc(100vw-1.5rem))] panel shadow-xl overflow-auto max-h-[70dvh] z-50">
                                <div className="px-4 py-3 border-b border-black/[0.08]">
                                    <p className="text-sm font-semibold">Gifts</p>
                                </div>
                                <div className="max-h-80 overflow-y-auto">
                                    {gifts.length === 0 ? (
                                        <p className="text-center text-muted text-sm py-6">No gifts yet</p>
                                    ) : gifts.map(g => (
                                        <div key={g.id} className={`px-3 py-3 transition border-b border-black/[0.05] last:border-0 ${!g.read_at ? 'bg-brand-rust/5' : 'hover:bg-black/[0.04]'}`}>
                                            <div className="flex gap-3">
                                                {/* Book cover */}
                                                <div className="w-10 h-14 rounded overflow-hidden shrink-0">
                                                    <BookCover book={g} compact />
                                                </div>
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm text-ink font-medium truncate">{g.title || g.book_title || 'Gift Book'}</p>
                                                    {g.author && <p className="text-xs text-muted truncate">{g.author}</p>}
                                                    <p className="text-xs text-brand-rust mt-0.5">From {g.sender_name || 'Someone'}</p>
                                                    {!g.recipient_user_id && (
                                                        <button
                                                            onClick={() => handleClaimGift(g.id)}
                                                            disabled={claimingId === g.id}
                                                            className="mt-1.5 text-xs px-2.5 py-1 bg-brand-rust/20 hover:bg-brand-rust/30 text-brand-rust rounded-lg transition disabled:opacity-50"
                                                        >
                                                            {claimingId === g.id ? 'Adding…' : '+ Add to Library'}
                                                        </button>
                                                    )}
                                                    {g.recipient_user_id && <p className="mt-1 text-xs text-emerald-800">In your library ✓</p>}
                                                </div>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Cart */}
                    <button onClick={toggleCart} className="icon-btn" aria-label="Open cart" title="Cart">
                        <ShoppingCart />
                        {cartQty > 0 && (
                            <span className="badge-count">
                                {cartQty}
                            </span>
                        )}
                    </button>

                    {/* User menu */}
                    <div className="relative" ref={menuRef}>
                        <button aria-label="Account menu" aria-expanded={menuOpen} onClick={() => toggle('account')}
                            className="flex items-center gap-2 p-1.5 rounded-full sm:rounded-lg hover:bg-brand-soft">
                            {user?.profile_pic ? (
                                <img loading="lazy" decoding="async" src={user.profile_pic} alt="" className="w-8 h-8 rounded-full object-cover ring-1 ring-brand-rust/30" />
                            ) : (
                                <span className="w-8 h-8 rounded-full bg-brand-gold/20 text-brand-bronze grid place-items-center text-sm font-semibold">
                                    {(user?.name || 'U')[0].toUpperCase()}
                                </span>
                            )}
                            <span className="hidden sm:block text-sm text-muted max-w-[100px] truncate">{user?.name || 'Account'}</span>
                            <ChevronDown className="hidden sm:block w-4 h-4 text-muted" />
                        </button>
                        {menuOpen && (
                            <div className="absolute right-0 top-full mt-2.5 w-52 panel shadow-xl overflow-auto max-h-[70dvh] z-50">
                                <Link to="/profile" className="flex items-center gap-2.5 px-4 py-3 text-sm hover:bg-brand-soft">
                                    <Settings className="w-4 h-4" /> Profile
                                </Link>
                                <Link to="/orders" className="flex items-center gap-2.5 px-4 py-3 text-sm hover:bg-brand-soft">
                                    <Package className="w-4 h-4" /> Orders
                                </Link>
                                <div className="h-px bg-black/[0.08] mx-3" />
                                <button onClick={handleLogout} className="w-full text-left flex items-center gap-2.5 px-4 py-3 text-sm text-red-700 hover:bg-brand-soft transition">
                                    <LogOut className="w-4 h-4" /> Sign Out
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </nav>
    );
}
