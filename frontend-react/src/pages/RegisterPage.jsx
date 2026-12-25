import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthLayout from '../components/AuthLayout';
import PasswordField from '../components/PasswordField';
import toast from 'react-hot-toast';
import useStore from '../store/useStore';
import { register } from '../lib/api';
import { isValidEmail } from '../lib/utils';

export default function RegisterPage() {
    const navigate = useNavigate();
    const setAuth = useStore(s => s.setAuth);
    const [form, setForm] = useState({ name: '', email: '', password: '', phone: '' });
    const [loading, setLoading] = useState(false);

    const set = key => e => setForm(f => ({ ...f, [key]: e.target.value }));

    function validate() {
        if (!form.name.trim()) { toast.error('Name required'); return false; }
        if (!isValidEmail(form.email)) { toast.error('Valid email required'); return false; }
        if (form.password.length < 6) { toast.error('Password must be at least 6 characters'); return false; }
        return true;
    }

    async function handleSubmit(e) {
        e.preventDefault();
        if (!validate()) return;
        setLoading(true);
        try {
            const { token, user } = await register({ name: form.name.trim(), email: form.email.trim(), password: form.password, phone: form.phone.trim() });
            setAuth(token, user);
            navigate('/home', { replace: true });
        } catch (err) {
            toast.error(err.message || 'Registration failed');
        } finally { setLoading(false); }
    }

    return (
        <AuthLayout title="Create an account" description="Build a personal library of books you love." loading={loading}>
            <form className="space-y-4" onSubmit={handleSubmit}>
                {[
                    ['name', 'Full name', 'text', 'Your name'],
                    ['email', 'Email address', 'email', 'you@example.com'],
                    ['phone', 'Phone number (optional)', 'tel', 'Phone number'],
                ].map(([key, label, type, placeholder]) => (
                    <div key={key}>
                        <label className="form-label" htmlFor={key}>{label}</label>
                        <input id={key} name={key} type={type} placeholder={placeholder} value={form[key]} onChange={set(key)}
                            required={key !== 'phone'} autoComplete={key === 'phone' ? 'tel' : key} className="field" />
                    </div>
                ))}
                <PasswordField label="Password" name="password" placeholder="At least 6 characters"
                    value={form.password} onChange={set('password')} minLength={6} />
                <button type="submit" className="btn-primary w-full min-h-12" disabled={loading}>
                    {loading ? 'Creating account…' : 'Create account'}
                </button>
            </form>
            <p className="mt-6 text-center text-sm text-muted">Already have an account?{' '}
                <Link to="/" className="text-brand-rust font-semibold hover:underline">Sign in</Link>
            </p>
        </AuthLayout>
    );
}
