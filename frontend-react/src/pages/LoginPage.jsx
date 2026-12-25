import { googleIdToken, loadGoogle } from '../lib/google';
import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowRight, LoaderCircle } from 'lucide-react';
import AuthLayout from '../components/AuthLayout';
import PasswordField from '../components/PasswordField';
import toast from 'react-hot-toast';
import useStore from '../store/useStore';
import { login, loginWithGoogle } from '../lib/api';

function prepareGoogle() {
    loadGoogle().catch(() => {}); // Allow email sign-in even when the Google SDK is unavailable.
}

export default function LoginPage() {
    const navigate = useNavigate();
    const setAuth = useStore(s => s.setAuth);
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loading, setLoading] = useState(false);

    // Touch devices often have no hover or focus before the sign-in tap.
    useEffect(prepareGoogle, []);

    // Fetch the library UI alongside authentication, before navigating there.
    function preloadLibrary() {
        import('./HomePage').catch(() => {});
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (!email.trim() || !password) { toast.error('Fill in all fields'); return; }
        setLoading('email');
        preloadLibrary();
        try {
            const { token, user } = await login({ email: email.trim(), password });
            setAuth(token, user);
            navigate(user?.is_admin ? '/admin' : '/home', { replace: true });
        } catch (err) {
            toast.error(err.message || 'Login failed');
        } finally { setLoading(false); }
    }

    async function handleGoogle() {
        setLoading('preparing');
        try {
            const signIn = googleIdToken(() => setLoading('google'));
            preloadLibrary();
            const idToken = await signIn;
            setLoading('connecting');
            const { token, user } = await loginWithGoogle(idToken);
            setAuth(token, user);
            navigate(user?.is_admin ? '/admin' : '/home', { replace: true });
        } catch (err) {
            toast.error(err.message || 'Google sign-in failed');
        } finally { setLoading(false); }
    }

    return (
        <AuthLayout title="Welcome back" description="Sign in to pick up where you left off." loading={loading}>
            <form className="space-y-5" onSubmit={handleSubmit}>
                <div>
                    <label className="form-label" htmlFor="email">Email address</label>
                    <input id="email" name="email" type="email" autoComplete="username" required className="field"
                        placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
                </div>
                <PasswordField label="Password" autoComplete="current-password" name="password" placeholder="Enter your password"
                    value={password} onChange={e => setPassword(e.target.value)} />
                <button type="submit" className="btn-primary w-full min-h-12" disabled={!!loading}>
                    {loading === 'email' ? <><LoaderCircle className="animate-spin" size={18} /> Signing in…</> :
                        <>Sign in <ArrowRight size={18} /></>}
                </button>
            </form>
            <div className="flex items-center gap-4 text-xs text-muted my-5">
                <hr className="border-line flex-1" />or<hr className="border-line flex-1" />
            </div>
            <button type="button" className="btn-secondary border-[#bbb3a9] text-ink w-full min-h-12"
                onPointerEnter={prepareGoogle} onFocus={prepareGoogle} onClick={handleGoogle} disabled={!!loading}>
                <svg width="19" height="19" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z"/>
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06a6.6 6.6 0 0 1-6.16-4.55H2.18v2.84A11 11 0 0 0 12 23Z"/>
                    <path fill="#FBBC05" d="M5.84 14.09a6.6 6.6 0 0 1 0-4.18V7.07H2.18a11 11 0 0 0 0 9.86Z"/>
                    <path fill="#EA4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.14-3.15A10.5 10.5 0 0 0 12 1a11 11 0 0 0-9.82 6.07l3.66 2.84A6.6 6.6 0 0 1 12 5.36Z"/>
                </svg>
                {loading === 'preparing' ? 'Opening Google…' : loading === 'google' ? 'Waiting for Google…' :
                    loading === 'connecting' ? 'Finishing sign-in…' : 'Continue with Google'}
            </button>
            <p className="mt-7 text-sm text-muted text-center">
                New to BookNook? <Link className="font-semibold text-brand-rust hover:underline" to="/register">Create an account</Link>
            </p>
        </AuthLayout>
    );
}
