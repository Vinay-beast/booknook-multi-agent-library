import { useState, useEffect, useRef } from 'react';
import { User, Lock, MapPin, Camera, Plus, Trash2, Info } from 'lucide-react';
import PasswordField from '../components/PasswordField';
import toast from 'react-hot-toast';
import useStore from '../store/useStore';
import { getProfile, updateProfile, changePassword, uploadProfilePic, deleteAddress } from '../lib/api';
import { googleIdToken } from '../lib/google';
import AddressForm from '../components/AddressForm';

const TABS = [
    { id: 'profile', label: 'Profile', icon: User },
    { id: 'password', label: 'Password', icon: Lock },
    { id: 'addresses', label: 'Addresses', icon: MapPin },
];

export default function ProfilePage() {
    const token = useStore((s) => s.token);
    const user = useStore((s) => s.user);
    const setUser = useStore((s) => s.setUser);
    const [tab, setTab] = useState('profile');
    const [profile, setProfile] = useState(null);
    const [loadError, setLoadError] = useState(false);
    const [retry, setRetry] = useState(0);
    const [picLoading, setPicLoading] = useState(false);
    const [saveLoading, setSaveLoading] = useState(false);
    const [pwForm, setPwForm] = useState({ current: '', new: '', confirm: '' });
    const [addresses, setAddresses] = useState([]);
    const [showNewAddr, setShowNewAddr] = useState(false);
    const fileRef = useRef(null);

    useEffect(() => {
        if (!token) return;
        let active = true;
        setLoadError(false);
        getProfile(token)
            .then((u) => {
                if (!active) return;
                setUser(u);
                setAddresses(u.addresses);
                setProfile({ name: u.name || '', email: u.email || '', phone: u.phone || '', bio: u.bio || '' });
            })
            .catch(() => {
                if (active) setLoadError(true);
            });
        return () => {
            active = false;
        };
    }, [token, setUser, retry]);

    async function handleSaveProfile(e) {
        e.preventDefault();
        if (!profile.name.trim()) {
            toast.error('Name required');
            return;
        }
        setSaveLoading(true);
        try {
            const updated = await updateProfile(token, { name: profile.name.trim(), phone: profile.phone.trim(), bio: profile.bio.trim() });
            setUser(updated);
            toast.success('Profile updated!');
        } catch (e) {
            toast.error(e.message || 'Failed');
        } finally {
            setSaveLoading(false);
        }
    }

    async function handlePicChange(e) {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (file.size > 5 * 1024 * 1024) {
            toast.error('Image must be under 5MB');
            return;
        }
        setPicLoading(true);
        try {
            setUser(await uploadProfilePic(token, file));
            toast.success('Photo updated!');
        } catch (e) {
            toast.error(e.message || 'Upload failed');
        } finally {
            setPicLoading(false);
        }
    }

    async function handleChangePassword(e) {
        e.preventDefault();
        if (!pwForm.current && user?.has_password) {
            toast.error('Current password required');
            return;
        }
        if (pwForm.new.length < 6) {
            toast.error('New password must be at least 6 characters');
            return;
        }
        if (pwForm.new !== pwForm.confirm) {
            toast.error('Passwords do not match');
            return;
        }
        setSaveLoading(true);
        try {
            const googleToken = user?.has_password === 0 ? await googleIdToken() : undefined;
            await changePassword(token, { oldPassword: pwForm.current, newPassword: pwForm.new, googleToken });
            setUser({ ...user, has_password: 1 });
            setPwForm({ current: '', new: '', confirm: '' });
            toast.success('Password changed!');
        } catch (e) {
            toast.error(e.message || 'Failed');
        } finally {
            setSaveLoading(false);
        }
    }

    async function handleDeleteAddress(id) {
        try {
            await deleteAddress(token, id);
            setAddresses((a) => a.filter((x) => x.id !== id));
            toast.success('Removed');
        } catch {
            toast.error('Failed');
        }
    }

    if (loadError)
        return (
            <div className="text-center py-20" role="alert">
                <p className="text-muted mb-3">Couldn’t load your profile.</p>
                <button className="btn-secondary" onClick={() => setRetry((n) => n + 1)}>
                    Retry
                </button>
            </div>
        );
    if (!profile)
        return (
            <p className="text-center py-20 text-muted" role="status">
                Loading profile…
            </p>
        );
    const displayPic = user?.profile_pic;

    const firstPassword = user?.has_password === 0;
    return (
        <div className="page max-w-5xl">
            <h1 className="text-3xl sm:text-4xl mb-4 sm:mb-6">Account settings</h1>
            <div className="grid md:grid-cols-[16rem_minmax(0,1fr)] items-start gap-5 md:gap-8">
                <aside className="panel overflow-hidden">
                    <div className="flex md:flex-col md:text-center gap-3 md:gap-4 items-center p-4 md:p-5 border-b border-line">
                        <div className="relative shrink-0 p-1">
                            <div className="w-14 h-14 md:w-20 md:h-20 rounded-full overflow-hidden bg-brand-soft ring-2 ring-brand-rust/30">
                                {displayPic ? (
                                    <img src={displayPic} alt="Profile" className="w-full h-full object-cover" />
                                ) : (
                                    <div className="w-full h-full grid place-items-center text-2xl md:text-3xl font-display bg-brand-soft text-brand-bronze">
                                        {(user?.name || 'U')[0].toUpperCase()}
                                    </div>
                                )}
                            </div>
                            <button
                                aria-label="Change profile picture"
                                onClick={() => fileRef.current?.click()}
                                disabled={picLoading || saveLoading}
                                className="absolute bottom-0 right-0 w-6 h-6 md:w-7 md:h-7 ring-2 ring-white rounded-full bg-brand-rust hover:bg-brand-deep text-white flex items-center justify-center shadow transition"
                            >
                                {picLoading ? (
                                    <div className="w-3 h-3 border border-brand-paper border-t-transparent rounded-full animate-spin" />
                                ) : (
                                    <Camera className="w-3.5 h-3.5" />
                                )}
                            </button>
                            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handlePicChange} />
                        </div>
                        <div className="min-w-0 max-w-full break-words">
                            <p className="text-ink font-semibold text-lg">{user?.name || '—'}</p>
                            <p className="text-muted text-sm">{user?.email}</p>
                            {user?.is_admin && <span className="tag tag-rust text-xs mt-1 inline-block">Admin</span>}
                        </div>
                    </div>

                    <nav aria-label="Account settings" className="grid grid-cols-3 md:grid-cols-1 gap-1 p-2">
                        {TABS.map(({ id, label, icon: Icon }) => (
                            <button
                                key={id}
                                aria-pressed={tab === id}
                                onClick={() => setTab(id)}
                                className={`flex flex-col md:flex-row justify-center md:justify-start items-center gap-1.5 md:gap-3 md:px-4 py-3 rounded-lg text-xs sm:text-sm font-medium transition-colors ${tab === id ? 'bg-brand-rust text-white' : 'text-muted hover:bg-brand-soft'}`}
                            >
                                <Icon size={17} />
                                {label}
                            </button>
                        ))}
                    </nav>
                </aside>
                <section className="panel p-5 sm:p-8">
                    <h2 className="section-title mb-5">
                        {tab === 'profile'
                            ? 'Personal information'
                            : tab === 'addresses'
                              ? 'Saved addresses'
                              : firstPassword
                                ? 'Set a password'
                                : 'Change password'}
                    </h2>
                    {tab === 'profile' && (
                        <form onSubmit={handleSaveProfile} className="space-y-5">
                            {[
                                ['name', 'Full name', 'text'],
                                ['email', 'Email address', 'email'],
                                ['phone', 'Phone number', 'tel'],
                                ['bio', 'Bio', 'textarea'],
                            ].map(([key, label, type]) => {
                                const Field = type === 'textarea' ? 'textarea' : 'input';
                                return (
                                    <div key={key}>
                                        <label className="form-label" htmlFor={key}>
                                            {label}
                                        </label>
                                        <Field
                                            id={key}
                                            type={Field === 'input' ? type : undefined}
                                            rows={3}
                                            disabled={key === 'email'}
                                            required={key === 'name'}
                                            className="field"
                                            value={profile[key]}
                                            onChange={(e) => setProfile((p) => ({ ...p, [key]: e.target.value }))}
                                        />
                                    </div>
                                );
                            })}
                            <button type="submit" disabled={saveLoading || picLoading} className="btn-primary w-full sm:w-auto">
                                {saveLoading ? 'Saving…' : 'Save changes'}
                            </button>
                        </form>
                    )}
                    {tab === 'password' && (
                        <form onSubmit={handleChangePassword} className="space-y-5">
                            {firstPassword && (
                                <div className="flex gap-3 rounded-xl border border-brand-gold/30 bg-amber-50 text-brand-bronze p-3 sm:p-4 text-sm leading-relaxed">
                                    <Info size={18} className="shrink-0 mt-0.5" />
                                    <p>You sign in with Google. To add email sign-in, set a password and confirm your Google account when prompted.</p>
                                </div>
                            )}
                            {[
                                ['current', 'Current password'],
                                ['new', 'New password'],
                                ['confirm', 'Confirm new password'],
                            ].map(([key, label]) =>
                                firstPassword && key === 'current' ? null : (
                                    <PasswordField
                                        key={key}
                                        label={label}
                                        name={key}
                                        autoComplete={key === 'current' ? 'current-password' : 'new-password'}
                                        minLength={key === 'current' ? undefined : 6}
                                        placeholder={
                                            key === 'new' ? 'At least 6 characters' : key === 'confirm' ? 'Repeat your new password' : ''
                                        }
                                        value={pwForm[key]}
                                        onChange={(e) => setPwForm((p) => ({ ...p, [key]: e.target.value }))}
                                    />
                                )
                            )}
                            <button type="submit" disabled={saveLoading || picLoading} className="btn-primary w-full sm:w-auto">
                                {saveLoading ? 'Saving…' : firstPassword ? 'Set password' : 'Update password'}
                            </button>
                        </form>
                    )}

                    {/* Addresses tab */}
                    {tab === 'addresses' && (
                        <div className="space-y-3">
                            {!addresses.length && !showNewAddr && <p className="text-muted text-sm">No saved addresses yet.</p>}
                            {addresses.map((a) => (
                                <div key={a.id} className="panel rounded-xl p-4 flex gap-3">
                                    <MapPin className="w-4 h-4 text-brand-rust mt-0.5 flex-shrink-0" />
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className="tag tag-rust text-xs">{a.label}</span>
                                            <span className="text-sm font-medium text-ink">{a.recipient}</span>
                                        </div>
                                        <p className="text-sm text-muted">
                                            {a.street}, {a.city}, {a.state} {a.zip}
                                        </p>
                                    </div>
                                    <button
                                        aria-label={`Delete ${a.label} address`}
                                        onClick={() => handleDeleteAddress(a.id)}
                                        className="icon-btn text-red-700 hover:bg-red-50"
                                    >
                                        <Trash2 className="w-4 h-4" />
                                    </button>
                                </div>
                            ))}

                            {showNewAddr ? (
                                <AddressForm
                                    token={token}
                                    onCancel={() => setShowNewAddr(false)}
                                    onSave={(address) => {
                                        setAddresses((prev) => [address, ...prev]);
                                        setShowNewAddr(false);
                                    }}
                                />
                            ) : (
                                <button onClick={() => setShowNewAddr(true)} className="btn-secondary">
                                    <Plus className="w-4 h-4" /> Add address
                                </button>
                            )}
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}
