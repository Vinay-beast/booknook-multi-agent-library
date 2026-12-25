import { useId, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

export default function PasswordField({ label, autoComplete = 'new-password', ...props }) {
    const id = useId();
    const [visible, setVisible] = useState(false);
    const Icon = visible ? EyeOff : Eye;
    return (
        <div>
            <label htmlFor={id} className="form-label">{label}</label>
            <div className="relative">
                <input {...props} id={id} type={visible ? 'text' : 'password'} autoComplete={autoComplete}
                    className="field pr-12" required />
                <button type="button" className="icon-btn absolute top-1/2 right-1 -translate-y-1/2"
                    aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
                    onClick={() => setVisible(v => !v)}>
                    <Icon />
                </button>
            </div>
        </div>
    );
}
